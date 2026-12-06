import { parseEntryData } from '../../src/systems/naruto-sns/entries.ts';
import type { EntryKind } from '../../src/systems/naruto-sns/entries.ts';
import { classify } from './classify.ts';
import { extractFields } from './fields.ts';
import { flattenOutline, sortByReadingOrder } from './outline.ts';
import { bodyText, linesBetween, toLines } from './text.ts';
import type { LayoutOptions } from './text.ts';
import type { OutlineNode, Page } from './types.ts';

export const PATH_SEPARATOR = ' > ';

export type BuiltEntry = {
  sourcePath: string;
  parentPath: string | null;
  depth: number;
  page: number;
  kind: EntryKind;
  name: string;
  source: string;
  data: Record<string, unknown>;
  body: string;
};

export type InvalidEntry = { sourcePath: string; page: number; problems: string[] };

export type BuildReport = {
  entries: BuiltEntry[];
  invalid: InvalidEntry[];
  /** Entradas cujo texto fala de chakra: revisão manual do custo (ADR-29). */
  chakraMentions: { sourcePath: string; page: number }[];
  /** Rótulos em negrito que o script não conhece, para decidir se viram campos. */
  unknownLabels: { sourcePath: string; label: string }[];
};

export type BuildOptions = LayoutOptions & { book: string };

export function buildEntries(pages: Page[], outline: OutlineNode[], options: BuildOptions): BuildReport {
  const lines = pages.flatMap((page) => toLines(page, options));
  const ordered = sortByReadingOrder(flattenOutline(outline, options.splitX));
  const report: BuildReport = { entries: [], invalid: [], chakraMentions: [], unknownLabels: [] };
  const seen = new Set<string>();

  ordered.forEach((entry, index) => {
    const sourcePath = entry.path.join(PATH_SEPARATOR);
    const page = entry.start.page;
    if (seen.has(sourcePath)) {
      report.invalid.push({ sourcePath, page, problems: ['caminho repetido no sumário'] });
      return;
    }
    seen.add(sourcePath);

    const own = linesBetween(lines, entry.start, ordered[index + 1]?.start);
    const { kind, name, data: classified } = classify(entry.path, entry.hasChildren);
    const { fields, unknownLabels } = extractFields(kind, own);
    for (const label of unknownLabels) report.unknownLabels.push({ sourcePath, label });

    const parsed = parseEntryData(kind, { ...classified, ...fields });
    if (!parsed.ok) {
      report.invalid.push({ sourcePath, page, problems: parsed.problems });
      return;
    }
    // Compara com o título do sumário, não com o nome: "Potencializar [Meta]" vira só "Potencializar".
    const body = bodyText(own, entry.path.at(-1) ?? name);
    if (/chakra/i.test(body)) report.chakraMentions.push({ sourcePath, page });

    report.entries.push({
      sourcePath,
      parentPath: entry.path.length > 1 ? entry.path.slice(0, -1).join(PATH_SEPARATOR) : null,
      depth: entry.path.length - 1,
      page,
      kind,
      name,
      source: `${options.book}, p. ${String(page)}`,
      data: parsed.data,
      body,
    });
  });

  // Uma entrada cujo pai ficou de fora não tem onde se pendurar; nem os filhos dela.
  for (;;) {
    const kept = new Set(report.entries.map((e) => e.sourcePath));
    const orphans = report.entries.filter((e) => e.parentPath !== null && !kept.has(e.parentPath));
    if (orphans.length === 0) break;
    for (const orphan of orphans) {
      report.invalid.push({ sourcePath: orphan.sourcePath, page: orphan.page, problems: ['o pai não entrou'] });
    }
    report.entries = report.entries.filter((e) => !orphans.includes(e));
  }
  return report;
}
