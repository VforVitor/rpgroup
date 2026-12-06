import type { Column, OutlineNode, Position } from './types.ts';

export type OutlineEntry = {
  /** Títulos do topo até a entrada; vira o source_path, chave da ingestão (ADR-28). */
  path: string[];
  start: Position;
  hasChildren: boolean;
};

/** Distância, em pontos, abaixo da qual duas alturas contam como a mesma linha. */
export const Y_TOLERANCE = 2;

export function cleanTitle(title: string): string {
  return title.replace(/\s+/g, ' ').trim();
}

export function columnOf(x: number, splitX: number): Column {
  return x < splitX ? 0 : 1;
}

/** Ordem de leitura: página, depois coluna, depois de cima para baixo. */
export function comparePositions(a: Position, b: Position): number {
  if (a.page !== b.page) return a.page - b.page;
  if (a.column !== b.column) return a.column - b.column;
  if (Math.abs(a.y - b.y) <= Y_TOLERANCE) return 0;
  return b.y - a.y;
}

/** Achata o sumário em entradas, na ordem do sumário, cada uma com o caminho completo. */
export function flattenOutline(nodes: OutlineNode[], splitX: number, parent: string[] = []): OutlineEntry[] {
  return nodes.flatMap((node) => {
    const path = [...parent, cleanTitle(node.title)];
    const entry: OutlineEntry = {
      path,
      start: { page: node.page, column: columnOf(node.x, splitX), y: node.y },
      hasChildren: node.children.length > 0,
    };
    return [entry, ...flattenOutline(node.children, splitX, path)];
  });
}

/**
 * Ordena as entradas pela posição no livro. A ordem do sumário nem sempre é a da página,
 * e o texto de uma entrada vai até o começo da próxima na leitura. A ordenação é estável:
 * entradas no mesmo ponto (um pai e seu primeiro filho) mantêm a ordem do sumário.
 */
export function sortByReadingOrder(entries: OutlineEntry[]): OutlineEntry[] {
  return [...entries].sort((a, b) => comparePositions(a.start, b.start));
}
