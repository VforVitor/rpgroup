import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { OutlineNode, Page, TextItem } from './types.ts';

/**
 * Lê o PDF: o texto de cada página, com posição e negrito, e o sumário interno (marcadores).
 * É a única parte que depende do pdfjs; o resto da ingestão trabalha sobre estes dados.
 */
export async function readPdf(data: Uint8Array): Promise<{ pages: Page[]; outline: OutlineNode[] }> {
  // fontExtraProperties guarda o nome real da fonte, de onde sai o negrito.
  const task = getDocument({ data, verbosity: 0, fontExtraProperties: true });
  const doc = await task.promise;
  try {
    const pages: Page[] = [];
    for (let number = 1; number <= doc.numPages; number++) {
      const page = await doc.getPage(number);
      // A lista de operações carrega as fontes da página em commonObjs.
      await page.getOperatorList();
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const fonts = new Map<string, string>();
      const items: TextItem[] = [];
      for (const item of content.items) {
        if (!('str' in item) || item.str.trim() === '') continue;
        let fontName = fonts.get(item.fontName);
        if (fontName === undefined) {
          const font: unknown = page.commonObjs.get(item.fontName);
          fontName = typeof font === 'object' && font !== null && 'name' in font && typeof font.name === 'string' ? font.name : '';
          fonts.set(item.fontName, fontName);
        }
        // Wingdings e Symbol são só os marcadores das listas.
        if (/wingdings|symbol/i.test(fontName)) continue;
        items.push({
          x: item.transform[4] as number,
          y: item.transform[5] as number,
          width: item.width,
          size: item.height,
          text: item.str,
          bold: /bold|black|heavy/i.test(fontName),
        });
      }
      pages.push({ number, width: viewport.width, height: viewport.height, items });
      page.cleanup();
    }

    type RawNode = { title: string; dest: string | unknown[] | null; items: RawNode[] };
    const readNodes = async (nodes: RawNode[]): Promise<OutlineNode[]> => {
      const result: OutlineNode[] = [];
      for (const node of nodes) {
        const dest = typeof node.dest === 'string' ? await doc.getDestination(node.dest) : node.dest;
        // Só destinos XYZ dizem a posição na página; sem ela a entrada não tem onde começar.
        if (!Array.isArray(dest) || (dest[1] as { name?: string } | undefined)?.name !== 'XYZ') {
          throw new Error(`Marcador sem posição na página: ${node.title}`);
        }
        const pageIndex = await doc.getPageIndex(dest[0] as Parameters<typeof doc.getPageIndex>[0]);
        result.push({
          title: node.title,
          page: pageIndex + 1,
          x: Number(dest[2]),
          y: Number(dest[3]),
          children: await readNodes(node.items),
        });
      }
      return result;
    };
    // Os tipos dizem que sempre há sumário, mas um PDF sem marcadores devolve null.
    const raw: unknown = await doc.getOutline();
    const outline = await readNodes(Array.isArray(raw) ? (raw as RawNode[]) : []);
    return { pages, outline };
  } finally {
    await task.destroy();
  }
}
