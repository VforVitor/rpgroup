import { describe, expect, it } from 'vitest';
import { bodyText, lineText, linesBetween, toLines } from '../scripts/ingest/text.ts';
import { HEIGHT, LAYOUT, LEFT, RIGHT, item, line, page } from './ingest-helpers.ts';

describe('toLines', () => {
  const lines = toLines(
    page(7, [
      item(LEFT, HEIGHT - 20, 'PODERES'), // cabeçalho, na margem de cima
      item(LEFT, 18, '7'), // número da página, na margem de baixo
      item(RIGHT, 500, 'direita'),
      item(LEFT + 60, 500, 'Padrão'),
      item(LEFT, 500.5, 'Ação:', true),
      item(LEFT, 485, 'segunda linha'),
    ]),
    LAYOUT,
  );

  it('separa as colunas, junta os pedaços de cada linha e lê na ordem', () => {
    expect(lines.map((l) => [l.column, lineText(l)])).toEqual([
      [0, 'Ação: Padrão'],
      [0, 'segunda linha'],
      [1, 'direita'],
    ]);
  });

  it('guarda o negrito de cada trecho', () => {
    expect(lines[0]?.segments).toEqual([
      { text: 'Ação:', bold: true },
      { text: ' Padrão', bold: false },
    ]);
  });

  it('descarta o cabeçalho e o número da página', () => {
    expect(lines.map(lineText)).not.toContain('PODERES');
    expect(lines.map(lineText)).not.toContain('7');
  });

  it('não põe espaço entre pedaços que se tocam', () => {
    const [joined] = toLines(page(1, [item(LEFT, 300, 'Kuchi'), item(LEFT + 25, 300, 'yose')]), LAYOUT);
    expect(joined && lineText(joined)).toBe('Kuchiyose');
  });
});

describe('linesBetween', () => {
  const lines = toLines(
    page(1, [
      item(LEFT, 500, 'A1'),
      item(LEFT, 400, 'TÍTULO B'),
      item(LEFT, 385, 'B1'),
      item(RIGHT, 500, 'B2'),
      item(RIGHT, 300, 'TÍTULO C'),
      item(RIGHT, 285, 'C1'),
    ]),
    LAYOUT,
  );

  it('pega do título da entrada até o começo da próxima, passando de coluna', () => {
    // O destino do marcador fica no topo do título, um pouco acima da linha.
    const b = linesBetween(lines, { page: 1, column: 0, y: 401 }, { page: 1, column: 1, y: 301 });
    expect(b.map(lineText)).toEqual(['TÍTULO B', 'B1', 'B2']);
  });

  it('a última entrada vai até o fim', () => {
    expect(linesBetween(lines, { page: 1, column: 1, y: 301 }, undefined).map(lineText)).toEqual(['TÍTULO C', 'C1']);
  });
});

describe('bodyText', () => {
  it('tira a linha do título quando ela repete o nome, em qualquer caixa', () => {
    expect(bodyText([line(400, ['ORBE']), line(385, 'Você cria um projétil.')], 'Orbe')).toBe('Você cria um projétil.');
  });

  it('mantém a primeira linha quando ela não é o título', () => {
    expect(bodyText([line(400, 'Texto.'), line(385, 'Mais texto.')], 'Orbe')).toBe('Texto.\nMais texto.');
  });
});
