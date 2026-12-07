import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { buildEntries } from '../scripts/ingest/build.ts';
import type { BuildReport } from '../scripts/ingest/build.ts';
import { LIVRO_BASICO } from '../scripts/ingest/livro-basico.ts';
import { readPdf } from '../scripts/ingest/pdf.ts';
import fixtureJson from './fixtures/livro-basico.json' with { type: 'json' };

/**
 * Teste de regressão do script de ingestão contra o Livro Básico real (critério de aceite da Fase 2).
 *
 * As entradas da fixture foram conferidas à mão contra as páginas do livro: começo e fim do texto,
 * campos, página e tipo. O repositório é público, então a fixture guarda só campos curtos e um
 * hash SHA-256 do texto, nunca o texto do livro. O PDF também fica fora do repositório: o teste
 * só roda com LIVRO_BASICO_PDF apontando para ele, e é pulado no CI.
 */
const fixture = z
  .object({
    totals: z.object({ entries: z.int(), byKind: z.record(z.string(), z.int()), invalid: z.int(), chakraReview: z.int() }),
    /** O custo de cada entrada com o rótulo "Custo de Chakra", conferido com o rótulo no livro (ADR-29). */
    chakra: z.record(z.string(), z.record(z.string(), z.unknown()).nullable()),
    entries: z.array(
      z.object({
        sourcePath: z.string(),
        kind: z.string(),
        name: z.string(),
        source: z.string(),
        data: z.record(z.string(), z.unknown()),
        bodyLines: z.int(),
        bodySha256: z.string().regex(/^[0-9a-f]{64}$/),
      }),
    ),
  })
  .parse(fixtureJson);

const pdfPath = process.env.LIVRO_BASICO_PDF;

describe.skipIf(!pdfPath)('regressão da ingestão no Livro Básico', () => {
  let report: BuildReport;

  beforeAll(async () => {
    const { pages, outline } = await readPdf(new Uint8Array(await readFile(pdfPath ?? '')));
    report = buildEntries(pages, outline, LIVRO_BASICO);
  }, 120_000);

  it('lê todas as entradas, sem inválidas', () => {
    const byKind: Record<string, number> = {};
    for (const entry of report.entries) byKind[entry.kind] = (byKind[entry.kind] ?? 0) + 1;
    expect(report.invalid).toHaveLength(fixture.totals.invalid);
    expect(report.entries).toHaveLength(fixture.totals.entries);
    expect(byKind).toEqual(fixture.totals.byKind);
    expect(report.chakraMentions).toHaveLength(fixture.totals.chakraReview);
    expect(report.unusedChakraExceptions).toEqual([]);
  });

  it('lê o custo de todas as entradas com o rótulo "Custo de Chakra"', () => {
    const actual = Object.fromEntries(
      Object.keys(fixture.chakra).map((path) => [path, report.entries.find((e) => e.sourcePath === path)?.data.chakraCost ?? null]),
    );
    expect(actual).toEqual(fixture.chakra);
    // Nenhuma outra entrada ganhou custo próprio sem estar na lista.
    const withCost = report.entries.filter((e) => e.data.chakraCost !== undefined).map((e) => e.sourcePath);
    expect(withCost.sort()).toEqual(Object.keys(fixture.chakra).filter((path) => fixture.chakra[path] !== null).sort());
    expect(report.unknownLabels.filter((u) => u.label === 'Custo de Chakra')).toEqual([]);
  });

  it.each(fixture.entries.map((entry) => [entry.name, entry] as const))('%s bate com o livro', (_, expected) => {
    const entry = report.entries.find((e) => e.sourcePath === expected.sourcePath);
    expect(entry, `entrada ausente: ${expected.sourcePath}`).toBeDefined();
    if (!entry) return;
    expect({ kind: entry.kind, name: entry.name, source: entry.source, data: entry.data }).toEqual({
      kind: expected.kind,
      name: expected.name,
      source: expected.source,
      data: expected.data,
    });
    expect(entry.body.split('\n')).toHaveLength(expected.bodyLines);
    expect(createHash('sha256').update(entry.body).digest('hex'), 'o texto mudou').toBe(expected.bodySha256);
  });
});
