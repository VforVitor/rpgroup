// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { readXlsx, XlsxError } from '../src/xlsx.ts';
import { buildXlsx, zip, type FixtureSheet } from './xlsx-fixture.ts';

const SHEETS: FixtureSheet[] = [
  { name: 'DATABOOK', cells: { A1: 'Capa' } },
  { name: 'PRINCIPAL', cells: { N2: 'NÍVEL DE CAMPANHA (NC)', N3: 4, D13: 'FORÇA', D14: 0, F14: 4, B36: 'A & B < C' } },
];

describe('readXlsx', () => {
  it.each([
    ['texto na célula, partes sem compressão e destinos absolutos (como a ficha da mesa)', { absoluteTargets: true }],
    ['texto numa tabela à parte, partes comprimidas e destinos relativos', { shared: true, deflate: true }],
  ])('lê as abas e as células: %s', async (_case, options) => {
    const book = await readXlsx(buildXlsx(SHEETS, options));
    expect(book.sheetNames).toEqual(['DATABOOK', 'PRINCIPAL']);
    const main = await book.sheet('PRINCIPAL');
    expect(main && Object.fromEntries(main)).toEqual({
      N2: 'NÍVEL DE CAMPANHA (NC)',
      N3: '4',
      D13: 'FORÇA',
      D14: '0',
      F14: '4',
      B36: 'A & B < C',
    });
  });

  it('nomes de aba e textos com aspas e apóstrofos chegam inteiros', async () => {
    const name = `Aba "1" d'água`;
    const sheets: FixtureSheet[] = [{ name, cells: { A1: 'Ele disse "oi" & saiu' } }];
    const book = await readXlsx(buildXlsx(sheets));
    expect(book.sheetNames).toEqual([name]);
    const cells = await book.sheet(name);
    expect(cells?.get('A1')).toBe('Ele disse "oi" & saiu');
  });

  it('uma aba que não existe devolve null', async () => {
    const book = await readXlsx(buildXlsx(SHEETS));
    expect(await book.sheet('INVENTÁRIO')).toBeNull();
  });

  it('decodifica entidades e junta os pedaços de texto de uma célula formatada', async () => {
    const files = {
      'xl/workbook.xml': '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="A" r:id="rId1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/a.xml"/></Relationships>',
      'xl/worksheets/a.xml':
        '<worksheet><sheetData><row><c r="A1" t="inlineStr"><is><r><t>N&#205;VEL </t></r><r><t>DE CAMPANHA</t></r></is></c><c r="B1"/><c r="C1"><v></v></c><c r="D1" t="str"><v>calculado</v></c></row></sheetData></worksheet>',
    };
    const cells = await (await readXlsx(zip(files))).sheet('A');
    expect(cells && Object.fromEntries(cells)).toEqual({ A1: 'NÍVEL DE CAMPANHA', D1: 'calculado' });
  });

  it.each([
    ['um arquivo que não é zip', () => new TextEncoder().encode('não sou uma planilha').buffer, 'O arquivo não é uma planilha .xlsx.'],
    ['um zip sem as partes de uma planilha', () => zip({ 'leia-me.txt': 'oi' }), 'O arquivo não é uma planilha .xlsx.'],
    ['uma parte comprimida corrompida', () => zip({ 'xl/workbook.xml': 'x', 'xl/_rels/workbook.xml.rels': 'y' }, false, { method: 8 }), 'A planilha está corrompida.'],
    ['uma compressão desconhecida', () => zip({ 'xl/workbook.xml': 'x', 'xl/_rels/workbook.xml.rels': 'y' }, false, { method: 12 }), 'A planilha usa uma compressão que o app não lê.'],
    ['uma parte grande demais para uma ficha', () => zip({ 'xl/workbook.xml': 'x', 'xl/_rels/workbook.xml.rels': 'y' }, false, { size: 9 * 1024 * 1024 }), 'A planilha é grande demais para uma ficha.'],
    ['um XML quebrado', () => zip({ 'xl/workbook.xml': '<workbook><sheets>', 'xl/_rels/workbook.xml.rels': '<Relationships/>' }), 'A planilha está corrompida.'],
  ])('recusa %s com uma mensagem clara', async (_case, build, message) => {
    const error = await readXlsx(build()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(XlsxError);
    expect((error as Error).message).toBe(message);
  });

  it('uma aba que aponta para uma parte que falta é recusada ao ser lida', async () => {
    const files = {
      'xl/workbook.xml': '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="A" r:id="rId1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/falta.xml"/></Relationships>',
    };
    const book = await readXlsx(zip(files));
    await expect(book.sheet('A')).rejects.toThrow('A planilha está corrompida.');
  });
});
