import type { Cells, Workbook } from '../xlsx.ts';

/**
 * Converte a planilha de ficha que a mesa usa (o modelo "Ficha SnS", com as abas PRINCIPAL e
 * PODERES E APTIDÕES) para a ficha do módulo Naruto Shinobi no Sho (ADR-31, atualização de
 * dezembro de 2026). Só código, sem LLM: cada valor está numa célula conhecida.
 *
 * Antes de ler, os rótulos do modelo são conferidos: uma planilha de outro formato é recusada em
 * vez de virar uma ficha errada. A ficha convertida ainda passa pela validação do módulo na API,
 * e o jogador confere antes de salvar.
 *
 * Fica de fora o que a planilha não guarda de forma confiável: os poderes e técnicas (texto livre,
 * escolhidos na busca do livro), as aptidões planejadas (a ficha guarda só o estado atual) e os
 * pontos concedidos pelo mestre (preenchidos na tela).
 */

const MAIN = 'PRINCIPAL';
const POWERS = 'PODERES E APTIDÕES';

/** Maiúsculas, sem acentos e sem marcas como o "*" das perícias treinadas. */
const fold = (text: string) =>
  text.normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/[*]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();

/** Rótulos que identificam o modelo: célula → começo do texto esperado. */
const LABELS: Record<string, string> = {
  N2: 'NIVEL DE CAMPANHA',
  D13: 'FORCA',
  F13: 'DESTREZA',
  H13: 'AGILIDADE',
  J13: 'PERCEPCAO',
  L13: 'VIGOR',
  N13: 'INTELIGENCIA',
  P13: 'ESPIRITO',
  B28: 'CC',
  B29: 'CD',
  B30: 'ESQ',
  B31: 'LM',
};

/** Atributos: a linha 14 da aba PRINCIPAL, na ordem dos rótulos da linha 13. */
const ATTRIBUTES: [key: string, ref: string, label: string][] = [
  ['strength', 'D14', 'Força'],
  ['dexterity', 'F14', 'Destreza'],
  ['agility', 'H14', 'Agilidade'],
  ['perception', 'J14', 'Percepção'],
  ['vigor', 'L14', 'Vigor'],
  ['intelligence', 'N14', 'Inteligência'],
  ['spirit', 'P14', 'Espírito'],
];

/** Valores base das Habilidades de Combate. */
const COMBAT_BASES: [key: string, ref: string][] = [
  ['cc', 'F28'],
  ['cd', 'F29'],
  ['esq', 'F30'],
  ['lm', 'F31'],
];

/** Perícias: a linha da planilha, o começo do rótulo esperado na coluna B, a chave na ficha do app e o nome. */
const SKILLS: [row: number, label: string, key: string, name: string][] = [
  [36, 'ACROBACIA', 'acrobatics', 'Acrobacia'],
  [37, 'ARTE', 'art', 'Arte'],
  [38, 'ATLETISMO', 'athletics', 'Atletismo'],
  [39, 'CIENCIA', 'naturalSciences', 'Ciências Naturais'],
  [40, 'CONCENTRACAO', 'concentration', 'Concentração'],
  [41, 'CULTURA', 'culture', 'Cultura'],
  [42, 'DISFARCE', 'disguise', 'Disfarce'],
  [43, 'ESCAPAR', 'escape', 'Escapar'],
  [44, 'FURTIVIDADE', 'stealth', 'Furtividade'],
  [45, 'LIDAR COM ANIMAIS', 'animalHandling', 'Lidar com Animais'],
  [46, 'MECANISMO', 'mechanisms', 'Mecanismo'],
  [47, 'MEDICINA', 'medicine', 'Medicina'],
  [48, 'OCULTISMO', 'occultism', 'Ocultismo'],
  [49, 'PRESTIDIGITACAO', 'sleightOfHand', 'Prestidigitação'],
  [50, 'PROCURAR', 'search', 'Procurar'],
  [51, 'PRONTIDAO', 'alertness', 'Prontidão'],
  [52, 'RASTREAR', 'tracking', 'Rastrear'],
  [53, 'VENEFICIO', 'poisons', 'Venefício'],
];

/** As aptidões ficam na coluna B da aba PODERES E APTIDÕES, a partir da linha 19. */
const APTITUDE_FIRST_ROW = 19;
const APTITUDE_LAST_ROW = 80;

/** Palavras que ficam em minúscula no nome de uma aptidão ("Saque Rápido", "Chakra de Vento"). */
const LOWERCASE = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'com']);

export type XlsxImport =
  | { ok: true; sheet: Record<string, unknown>; notes: string[] }
  | { ok: false; message: string };

const NOT_TEMPLATE = 'Esta planilha não é o modelo de ficha da mesa (abas PRINCIPAL e PODERES E APTIDÕES). Confira o arquivo ou preencha a ficha à mão.';

function integer(cells: Cells, ref: string, label: string): number | string {
  const raw = (cells.get(ref) ?? '0').trim();
  // Números inteiros, inclusive os que a planilha guarda como "4.0".
  if (!/^-?\d+(\.0+)?$/.test(raw)) return `A célula ${ref} (${label}) deveria ter um número inteiro, e tem "${raw}".`;
  return Number.parseInt(raw, 10);
}

/** "MAESTRIA (VERSATILIDADE)" → "Maestria": o app reconhece as aptidões pelo nome do livro. */
function aptitudeName(raw: string): string {
  const base = raw.replace(/\(.*?\)/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  return base
    .split(' ')
    .map((word, i) => (i > 0 && LOWERCASE.has(word) ? word : word.charAt(0).toUpperCase() + word.slice(1)))
    .join(' ');
}

export async function sheetFromXlsx(book: Workbook): Promise<XlsxImport> {
  const main = await book.sheet(MAIN);
  const powers = await book.sheet(POWERS);
  if (main === null || powers === null) return { ok: false, message: NOT_TEMPLATE };

  const labelsMatch =
    Object.entries(LABELS).every(([ref, expected]) => fold(main.get(ref) ?? '').startsWith(expected)) &&
    SKILLS.every(([row, label]) => fold(main.get(`B${String(row)}`) ?? '').startsWith(label)) &&
    fold(powers.get('B17') ?? '').startsWith('APTIDOES');
  if (!labelsMatch) return { ok: false, message: NOT_TEMPLATE };

  const problems: string[] = [];
  const read = (cells: Cells, ref: string, label: string) => {
    const value = integer(cells, ref, label);
    if (typeof value === 'string') {
      problems.push(value);
      return 0;
    }
    return value;
  };

  const campaignLevel = read(main, 'N3', 'Nível de Campanha');
  const attributes = Object.fromEntries(ATTRIBUTES.map(([key, ref, label]) => [key, read(main, ref, `atributo ${label}`)]));
  const combatBases = Object.fromEntries(COMBAT_BASES.map(([key, ref]) => [key, read(main, ref, `valor base de ${key.toUpperCase()}`)]));
  const skills: Record<string, number> = {};
  for (const [row, , key, name] of SKILLS) {
    const points = read(main, `G${String(row)}`, `pontos de ${name}`);
    // A ficha do app guarda só as perícias com pontos.
    if (points !== 0) skills[key] = points;
  }
  if (problems.length > 0) return { ok: false, message: problems.join(' ') };

  const aptitudes: string[] = [];
  const planned: string[] = [];
  for (let row = APTITUDE_FIRST_ROW; row <= APTITUDE_LAST_ROW; row++) {
    const raw = (powers.get(`B${String(row)}`) ?? '').trim();
    const folded = fold(raw);
    // Linhas vazias do modelo e o marcador "APTIDÃO" não são aptidões.
    if (raw === '' || folded === 'APTIDAO') continue;
    // "NC 6 | TALENTO NATURAL" é uma aptidão planejada para outro NC: a ficha guarda só o estado atual.
    if (/^NC\s*\d+\s*\|/.test(folded)) {
      planned.push(aptitudeName(raw.replace(/^[^|]*\|/, '')));
      continue;
    }
    aptitudes.push(aptitudeName(raw));
  }

  const notes = ['Poderes e técnicas não vêm da planilha: escolha as técnicas na busca do livro.'];
  if (planned.length > 0) notes.push(`Aptidões planejadas ficaram de fora (a ficha guarda só o estado atual): ${planned.join(', ')}.`);
  notes.push('Se o mestre concedeu pontos além da Tabela de Evolução, informe-os antes de salvar, ou a validação vai acusar pontos demais.');

  return { ok: true, sheet: { campaignLevel, attributes, combatBases, skills, aptitudes }, notes };
}
