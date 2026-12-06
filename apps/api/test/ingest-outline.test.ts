import { describe, expect, it } from 'vitest';
import { cleanTitle, comparePositions, flattenOutline, sortByReadingOrder } from '../scripts/ingest/outline.ts';
import { LEFT, RIGHT, SPLIT_X } from './ingest-helpers.ts';

const outline = [
  {
    title: 'Poderes',
    page: 10,
    x: LEFT,
    y: 500,
    children: [
      { title: 'Raiton', page: 10, x: RIGHT, y: 400, children: [] },
      { title: '  Kinobori   -  (Escalar)  ', page: 10, x: LEFT, y: 300, children: [] },
    ],
  },
];

describe('flattenOutline', () => {
  it('dá a cada marcador o caminho completo, a coluna e se tem filhos', () => {
    expect(flattenOutline(outline, SPLIT_X)).toEqual([
      { path: ['Poderes'], start: { page: 10, column: 0, y: 500 }, hasChildren: true },
      { path: ['Poderes', 'Raiton'], start: { page: 10, column: 1, y: 400 }, hasChildren: false },
      { path: ['Poderes', 'Kinobori - (Escalar)'], start: { page: 10, column: 0, y: 300 }, hasChildren: false },
    ]);
  });

  it('limpa espaços repetidos dos títulos', () => {
    expect(cleanTitle('  Kinobori   - (Escalar) ')).toBe('Kinobori - (Escalar)');
  });
});

describe('ordem de leitura', () => {
  it('lê por página, depois a coluna da esquerda, depois de cima para baixo', () => {
    expect(comparePositions({ page: 1, column: 1, y: 100 }, { page: 2, column: 0, y: 500 })).toBeLessThan(0);
    expect(comparePositions({ page: 1, column: 0, y: 100 }, { page: 1, column: 1, y: 500 })).toBeLessThan(0);
    expect(comparePositions({ page: 1, column: 0, y: 500 }, { page: 1, column: 0, y: 100 })).toBeLessThan(0);
    expect(comparePositions({ page: 1, column: 0, y: 100 }, { page: 1, column: 0, y: 101.5 })).toBe(0);
  });

  it('segue a página, não a ordem do sumário, e mantém a do sumário no mesmo ponto', () => {
    const sorted = sortByReadingOrder(flattenOutline(outline, SPLIT_X)).map((e) => e.path.at(-1));
    // Kinobori está na coluna da esquerda, antes de Raiton na da direita.
    expect(sorted).toEqual(['Poderes', 'Kinobori - (Escalar)', 'Raiton']);

    const tied = flattenOutline([{ title: 'Pai', page: 1, x: LEFT, y: 300, children: [{ title: 'Filho', page: 1, x: LEFT, y: 300, children: [] }] }], SPLIT_X);
    expect(sortByReadingOrder(tied).map((e) => e.path.at(-1))).toEqual(['Pai', 'Filho']);
  });
});
