/**
 * Monta planilhas .xlsx sintéticas para os testes, com o zlib do Node: nenhuma ficha real entra no
 * repositório. Imita as duas formas que aparecem nas planilhas de verdade: texto guardado na
 * própria célula (inlineStr, como a ficha da mesa) ou numa tabela à parte (sharedStrings).
 */
import { crc32, deflateRawSync } from 'node:zlib';

export type FixtureSheet = { name: string; cells: Record<string, string | number> };

type Options = {
  /** Textos numa tabela à parte (sharedStrings.xml) em vez de dentro da célula. */
  shared?: boolean;
  /** Partes comprimidas (deflate) em vez de guardadas sem compressão. */
  deflate?: boolean;
  /** Destinos das abas como caminho absoluto ("/xl/worksheets/...") em vez de relativo. */
  absoluteTargets?: boolean;
};

/**
 * Escapa o texto para XML, tanto em conteúdo de elemento quanto em valor de atributo: aspas também,
 * porque nomes de aba vão em name="...".
 */
const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

/** Um zip simples, com as partes dadas, guardadas ou comprimidas. */
export function zip(files: Record<string, string | Uint8Array>, deflate = false, overrides: { method?: number; size?: number } = {}): ArrayBuffer {
  const chunks: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const raw = Buffer.from(typeof content === 'string' ? Buffer.from(content, 'utf8') : content);
    const data = deflate ? deflateRawSync(raw) : raw;
    const method = overrides.method ?? (deflate ? 8 : 0);
    const size = overrides.size ?? raw.length;
    const nameBytes = Buffer.from(name, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc32(raw), 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(size, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    chunks.push(local, nameBytes, data);

    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(method, 10);
    entry.writeUInt32LE(crc32(raw), 16);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(size, 24);
    entry.writeUInt16LE(nameBytes.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, nameBytes);
    offset += local.length + nameBytes.length + data.length;
  }
  const centralBytes = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(centralBytes.length, 12);
  end.writeUInt32LE(offset, 16);
  const all = Buffer.concat([...chunks, centralBytes, end]);
  return all.buffer.slice(all.byteOffset, all.byteOffset + all.byteLength);
}

/** Uma planilha .xlsx com as abas e células dadas. */
export function buildXlsx(sheets: FixtureSheet[], { shared = false, deflate = false, absoluteTargets = false }: Options = {}): ArrayBuffer {
  const strings: string[] = [];
  const files: Record<string, string> = {};
  const rels = sheets.map((_, i) => {
    const target = absoluteTargets ? `/xl/worksheets/sheet${String(i + 1)}.xml` : `worksheets/sheet${String(i + 1)}.xml`;
    return `<Relationship Id="rId${String(i + 1)}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="${target}"/>`;
  });
  files['xl/_rels/workbook.xml.rels'] = `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>`;
  files['xl/workbook.xml'] =
    '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
    sheets.map((s, i) => `<sheet name="${escape(s.name)}" sheetId="${String(i + 1)}" r:id="rId${String(i + 1)}"/>`).join('') +
    '</sheets></workbook>';
  sheets.forEach((sheet, i) => {
    const cells = Object.entries(sheet.cells).map(([ref, value]) => {
      if (typeof value === 'number') return `<c r="${ref}"><v>${String(value)}</v></c>`;
      if (shared) {
        strings.push(value);
        return `<c r="${ref}" t="s"><v>${String(strings.length - 1)}</v></c>`;
      }
      return `<c r="${ref}" t="inlineStr"><is><t>${escape(value)}</t></is></c>`;
    });
    files[`xl/worksheets/sheet${String(i + 1)}.xml`] =
      `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1">${cells.join('')}</row></sheetData></worksheet>`;
  });
  if (shared) {
    files['xl/sharedStrings.xml'] =
      '<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      strings.map((s) => `<si><t>${escape(s)}</t></si>`).join('') +
      '</sst>';
  }
  return zip(files, deflate);
}
