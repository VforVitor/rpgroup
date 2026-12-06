import { Y_TOLERANCE, columnOf, comparePositions } from './outline.ts';
import type { Line, Page, Position, Segment, TextItem } from './types.ts';

export type LayoutOptions = {
  /** Onde termina a coluna da esquerda. */
  splitX: number;
  /** Faixa do topo e do rodapé com o cabeçalho e o número da página, que não são texto das entradas. */
  margin: number;
};

function joinItems(items: TextItem[]): Segment[] {
  const segments: Segment[] = [];
  let previousEnd: number | undefined;
  for (const item of items) {
    const last = segments.at(-1);
    // Um espaço entre pedaços que não se tocam e que não o trazem já.
    const gap = previousEnd !== undefined && item.x - previousEnd > 1;
    const needsSpace = gap && last !== undefined && !/\s$/.test(last.text) && !/^\s/.test(item.text);
    const text = (needsSpace ? ' ' : '') + item.text;
    if (last?.bold === item.bold) last.text += text;
    else segments.push({ text, bold: item.bold });
    previousEnd = item.x + item.width;
  }
  return segments;
}

/** Agrupa o texto de uma página em linhas, coluna por coluna, na ordem de leitura. */
export function toLines(page: Page, { splitX, margin }: LayoutOptions): Line[] {
  const groups: { column: 0 | 1; y: number; items: TextItem[] }[] = [];
  for (const item of page.items) {
    if (item.y < margin || item.y > page.height - margin) continue;
    const column = columnOf(item.x, splitX);
    let group = groups.find((g) => g.column === column && Math.abs(g.y - item.y) <= Y_TOLERANCE);
    if (!group) {
      group = { column, y: item.y, items: [] };
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups
    .map((g) => {
      const items = [...g.items].sort((a, b) => a.x - b.x);
      return {
        page: page.number,
        column: g.column,
        y: g.y,
        size: Math.max(...items.map((i) => i.size)),
        segments: joinItems(items),
      };
    })
    .sort(comparePositions);
}

export function lineText(line: Line): string {
  return line.segments.map((s) => s.text).join('').replace(/\s+/g, ' ').trim();
}

/** As linhas que ficam entre o começo de uma entrada e o começo da próxima. */
export function linesBetween(lines: Line[], start: Position, end: Position | undefined): Line[] {
  // O destino do marcador aponta o topo do título, então a linha do título já conta como
  // "no ponto ou depois" dele, e pertence à entrada que começa ali, não à anterior.
  return lines.filter(
    (line) => comparePositions(line, start) >= 0 && (end === undefined || comparePositions(line, end) < 0),
  );
}

function fold(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLocaleUpperCase('pt-BR');
}

/** O texto da entrada, sem a linha do título quando ela repete o nome. */
export function bodyText(lines: Line[], title: string): string {
  const texts = lines.map(lineText).filter((t) => t !== '');
  if (texts.length > 0 && fold(texts[0] ?? '') === fold(title)) texts.shift();
  return texts.join('\n');
}
