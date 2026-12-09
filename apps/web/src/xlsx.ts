/**
 * Leitor mínimo de planilhas .xlsx, no navegador e sem dependência (ADR-31, atualização de
 * dezembro de 2026). Um .xlsx é um zip com XML dentro: este módulo abre o zip, descompacta só as
 * partes pedidas (DecompressionStream, do próprio navegador) e lê o texto de cada célula.
 *
 * O arquivo nunca sai do aparelho: só a ficha convertida vai para a API. O leitor não executa
 * nada da planilha (fórmulas, macros): lê o valor guardado em cada célula, como texto. O XML é lido
 * pelo nosso próprio leitor (xml.ts), nunca pelo DOMParser do navegador.
 */

import { attribute, attributeNS, elementsByName, parseXml as parseXmlText, textContent, XmlError, type XmlElement } from './xml.ts';

/** As células de uma aba: referência ("D14") → valor como texto. */
export type Cells = ReadonlyMap<string, string>;

export type Workbook = {
  /** Os nomes das abas, na ordem da planilha. */
  sheetNames: string[];
  /** As células de uma aba, ou null se a aba não existe. */
  sheet: (name: string) => Promise<Cells | null>;
};

export class XlsxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'XlsxError';
  }
}

/** Uma ficha de personagem é pequena; acima disso, o arquivo não é o que esperamos (ou é um zip bomba). */
const MAX_PART_BYTES = 8 * 1024 * 1024;

type Entry = { method: number; compressedSize: number; size: number; localOffset: number };

/** O diretório central do zip: nome da parte → onde ela está e como foi comprimida. */
function readDirectory(bytes: Uint8Array<ArrayBuffer>): Map<string, Entry> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // O fim do diretório central fica nos últimos 22 bytes, mais um comentário de até 64 KB.
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new XlsxError('O arquivo não é uma planilha .xlsx.');
  const count = view.getUint16(end + 10, true);
  let offset = view.getUint32(end + 16, true);
  const decoder = new TextDecoder();
  const entries = new Map<string, Entry>();
  for (let i = 0; i < count; i++) {
    if (offset + 46 > bytes.length || view.getUint32(offset, true) !== 0x02014b50) throw new XlsxError('A planilha está corrompida.');
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    entries.set(name, {
      method: view.getUint16(offset + 10, true),
      compressedSize: view.getUint32(offset + 20, true),
      size: view.getUint32(offset + 24, true),
      localOffset: view.getUint32(offset + 42, true),
    });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

async function inflate(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const stream = new ReadableStream<BufferSource>({
    start(controller) {
      controller.enqueue(data);
      controller.close();
    },
  }).pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** O conteúdo de uma parte do zip, como texto. */
async function readPart(bytes: Uint8Array<ArrayBuffer>, entry: Entry): Promise<string> {
  if (entry.size > MAX_PART_BYTES || entry.compressedSize > MAX_PART_BYTES) throw new XlsxError('A planilha é grande demais para uma ficha.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const local = entry.localOffset;
  if (local + 30 > bytes.length || view.getUint32(local, true) !== 0x04034b50) throw new XlsxError('A planilha está corrompida.');
  const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
  const data = bytes.subarray(start, start + entry.compressedSize);
  if (data.length !== entry.compressedSize) throw new XlsxError('A planilha está corrompida.');
  let raw: Uint8Array;
  if (entry.method === 0) raw = data;
  else if (entry.method === 8) {
    try {
      raw = await inflate(data);
    } catch {
      throw new XlsxError('A planilha está corrompida.');
    }
  } else throw new XlsxError('A planilha usa uma compressão que o app não lê.');
  if (raw.length > MAX_PART_BYTES) throw new XlsxError('A planilha é grande demais para uma ficha.');
  return new TextDecoder().decode(raw);
}

function parseXml(text: string): XmlElement {
  try {
    return parseXmlText(text);
  } catch (e) {
    if (e instanceof XmlError) throw new XlsxError('A planilha está corrompida.');
    throw e;
  }
}

/** Todos os textos de um elemento (<t>), na ordem: células com formatação misturada têm vários. */
function textOf(element: XmlElement): string {
  return elementsByName(element, 't').map(textContent).join('');
}

const RELATIONSHIPS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/** Abre uma planilha .xlsx. Só o índice é lido aqui; cada aba é lida quando pedida. */
export async function readXlsx(data: ArrayBuffer): Promise<Workbook> {
  const bytes = new Uint8Array(data);
  const entries = readDirectory(bytes);
  const part = async (name: string) => {
    const entry = entries.get(name);
    return entry ? readPart(bytes, entry) : null;
  };

  const workbookXml = await part('xl/workbook.xml');
  const relsXml = await part('xl/_rels/workbook.xml.rels');
  if (workbookXml === null || relsXml === null) throw new XlsxError('O arquivo não é uma planilha .xlsx.');

  // Aba → arquivo: o workbook dá o id de cada aba, e as relações dão o arquivo de cada id.
  const targets = new Map<string, string>();
  for (const rel of elementsByName(parseXml(relsXml), 'Relationship')) {
    const target = attribute(rel, 'Target') ?? '';
    // O destino pode vir absoluto ("/xl/worksheets/sheet1.xml") ou relativo a xl/.
    targets.set(attribute(rel, 'Id') ?? '', target.startsWith('/') ? target.slice(1) : `xl/${target}`);
  }
  const sheets = new Map<string, string>();
  for (const sheet of elementsByName(parseXml(workbookXml), 'sheet')) {
    const id = attributeNS(sheet, RELATIONSHIPS, 'id') ?? '';
    const path = targets.get(id);
    if (path !== undefined) sheets.set(attribute(sheet, 'name') ?? '', path);
  }

  // Textos repetidos ficam numa tabela à parte; algumas planilhas não têm, e guardam o texto na célula.
  const sharedXml = await part('xl/sharedStrings.xml');
  const shared = sharedXml === null ? [] : elementsByName(parseXml(sharedXml), 'si').map(textOf);

  return {
    sheetNames: [...sheets.keys()],
    async sheet(name) {
      const path = sheets.get(name);
      if (path === undefined) return null;
      const xml = await part(path);
      if (xml === null) throw new XlsxError('A planilha está corrompida.');
      const cells = new Map<string, string>();
      for (const cell of elementsByName(parseXml(xml), 'c')) {
        const ref = attribute(cell, 'r');
        if (ref === null) continue;
        const type = attribute(cell, 't');
        const v = elementsByName(cell, 'v')[0];
        const value = v === undefined ? null : textContent(v);
        let text: string | null;
        if (type === 's') text = value === null ? null : (shared[Number(value)] ?? null);
        else if (type === 'inlineStr') text = textOf(cell);
        else text = value;
        if (text !== null && text !== '') cells.set(ref, text);
      }
      return cells;
    },
  };
}
