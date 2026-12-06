import type { Line, Page, TextItem } from '../scripts/ingest/types.ts';

// Páginas falsas no formato do livro: paisagem, duas colunas, y crescendo para cima.
export const WIDTH = 842;
export const HEIGHT = 595;
export const SPLIT_X = 421;
export const LEFT = 33;
export const RIGHT = 436;
export const LAYOUT = { splitX: SPLIT_X, margin: 30 };

export function item(x: number, y: number, text: string, bold = false): TextItem {
  return { x, y, width: text.length * 5, size: 12, text, bold };
}

export function page(number: number, items: TextItem[]): Page {
  return { number, width: WIDTH, height: HEIGHT, items };
}

export function line(y: number, ...segments: (string | [string])[]): Line {
  return {
    page: 1,
    column: 0,
    y,
    size: 12,
    // Um texto entre colchetes é negrito.
    segments: segments.map((s) => (typeof s === 'string' ? { text: s, bold: false } : { text: s[0], bold: true })),
  };
}
