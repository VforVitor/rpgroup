/** Um pedaço de texto do PDF. As coordenadas são as do PDF: y cresce para cima. */
export type TextItem = { x: number; y: number; width: number; size: number; text: string; bold: boolean };

export type Page = { number: number; width: number; height: number; items: TextItem[] };

/** Marcador do sumário interno do PDF, com o ponto da página onde a entrada começa. */
export type OutlineNode = { title: string; page: number; x: number; y: number; children: OutlineNode[] };

export type Column = 0 | 1;

/** Ponto na ordem de leitura: página, coluna (esquerda, depois direita) e altura. */
export type Position = { page: number; column: Column; y: number };

export type Segment = { text: string; bold: boolean };

export type Line = Position & { size: number; segments: Segment[] };
