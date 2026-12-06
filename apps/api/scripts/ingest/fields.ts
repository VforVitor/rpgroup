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
  },
  aptitude: {
    'pré-requisito': 'prerequisite',
    'pré-requisitos': 'prerequisite',
  },
};

/** Rótulos que abrem parágrafos do texto, sem virar campo. */
const TEXT_LABELS = new Set(['benefício', 'benefícios', 'normal', 'especial', 'evoluções', 'evolução', 'exemplo', 'nota', 'observação']);

export type ExtractedFields = { fields: Record<string, string>; unknownLabels: string[] };

function labelOf(line: Line): { label: string; rest: string } | undefined {
  const [first, ...others] = line.segments;
  if (!first?.bold) return undefined;
  const bold = first.text.trim();
  const after = others.map((s) => s.text).join('');
  // O dois-pontos ora vem dentro do negrito ("Ação:"), ora logo depois ("Pré-requisito" + ": ...").
  if (bold.endsWith(':')) return { label: bold.slice(0, -1).trim(), rest: after };
  if (after.trimStart().startsWith(':')) return { label: bold, rest: after.trimStart().slice(1) };
  return undefined;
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
    const found = labelOf(line);
    if (!found) continue;
    const key = found.label.toLocaleLowerCase('pt-BR');
    const field = labels[key];
    if (field === undefined) {
      if (!TEXT_LABELS.has(key)) result.unknownLabels.push(found.label);
      continue;
    }
    let value = found.rest;
    let previous = line;
    for (let j = i + 1; j < lines.length; j++) {
      const next = lines[j];
      if (!next || next.page !== previous.page || next.column !== previous.column) break;
      if (previous.y - next.y > previous.size * 1.6 || labelOf(next) || next.segments[0]?.bold) break;
      value += ' ' + next.segments.map((s) => s.text).join('');
      previous = next;
      i = j;
    }
    // Vale a primeira ocorrência; o texto pode repetir o rótulo mais adiante.
    if (!(field in result.fields)) {
      const cleaned = clean(value);
      if (cleaned !== '') result.fields[field] = cleaned;
    }
  }
  return result;
}
