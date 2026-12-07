import type { EntryKind } from '../../src/systems/naruto-sns/entries.ts';
import type { Line } from './types.ts';

/** Rótulos em negrito do livro ("Rótulo: valor") e o campo do schema de cada um. */
const FIELD_LABELS: Partial<Record<EntryKind, Record<string, string>>> = {
  effect: {
    'disponível para': 'availableFor',
    'pré-requisito': 'prerequisite',
    'pré-requisitos': 'prerequisite',
    ação: 'action',
    alcance: 'range',
    alvo: 'target',
    alvos: 'target',
    'área de efeito': 'area',
    dano: 'damage',
    duração: 'duration',
    // Vira o custo próprio da entrada em build.ts (ADR-29).
    'custo de chakra': 'chakraCost',
  },
  aptitude: {
    'pré-requisito': 'prerequisite',
    'pré-requisitos': 'prerequisite',
  },
};

/** Rótulos que abrem parágrafos do texto, sem virar campo. */
const TEXT_LABELS = new Set(['benefício', 'benefícios', 'normal', 'especial', 'evoluções', 'evolução', 'exemplo', 'nota', 'observação']);

export type ExtractedFields = { fields: Record<string, string>; unknownLabels: string[] };

type Labeled = { label: string; rest: string };

/**
 * Os pares "Rótulo: valor" de uma linha que começa com rótulo. Uma linha pode ter mais de um
 * par, como em "Dano: ver texto   Custo de Chakra: 3" (Livro Básico, p. 100): cada valor vai
 * até o próximo rótulo em negrito.
 */
function labelsOf(line: Line): Labeled[] {
  const pairs: Labeled[] = [];
  const segments = line.segments;
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i];
    if (!segment) continue;
    const bold = segment.bold ? segment.text.trim() : '';
    const next = segments[i + 1]?.text ?? '';
    let label: string | undefined;
    // O dois-pontos ora vem dentro do negrito ("Ação:"), ora logo depois ("Pré-requisito" + ": ...").
    if (bold.endsWith(':')) label = bold.slice(0, -1).trim();
    else if (bold !== '' && next.trimStart().startsWith(':')) {
      label = bold;
      i++;
      pairs.push({ label, rest: next.trimStart().slice(1) });
      continue;
    }
    if (label !== undefined) pairs.push({ label, rest: '' });
    else if (i === 0) return [];
    else {
      const last = pairs.at(-1);
      if (last) last.rest += segment.text;
    }
  }
  return pairs;
}

function clean(value: string): string {
  return value.replace(/\s+/g, ' ').trim().replace(/\.$/, '');
}

/**
 * Lê os campos "Rótulo: valor" das linhas da entrada. Um valor continua nas linhas seguintes
 * enquanto elas fazem parte do mesmo parágrafo: mesma coluna, sem rótulo e sem o espaço maior
 * que separa parágrafos.
 */
export function extractFields(kind: EntryKind, lines: Line[]): ExtractedFields {
  const labels = FIELD_LABELS[kind];
  const result: ExtractedFields = { fields: {}, unknownLabels: [] };
  if (!labels) return result;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const pairs = labelsOf(line);
    const last = pairs.at(-1);
    if (!last) continue;
    // Só o último valor da linha pode continuar nas linhas de baixo.
    let previous = line;
    for (let j = i + 1; j < lines.length; j++) {
      const next = lines[j];
      if (!next || next.page !== previous.page || next.column !== previous.column) break;
      if (previous.y - next.y > previous.size * 1.6 || next.segments[0]?.bold) break;
      last.rest += ' ' + next.segments.map((s) => s.text).join('');
      previous = next;
      i = j;
    }
    for (const { label, rest } of pairs) {
      const key = label.toLocaleLowerCase('pt-BR');
      const field = labels[key];
      if (field === undefined) {
        if (!TEXT_LABELS.has(key)) result.unknownLabels.push(label);
        continue;
      }
      // Vale a primeira ocorrência; o texto pode repetir o rótulo mais adiante.
      if (!(field in result.fields)) {
        const cleaned = clean(rest);
        if (cleaned !== '') result.fields[field] = cleaned;
      }
    }
  }
  return result;
}
