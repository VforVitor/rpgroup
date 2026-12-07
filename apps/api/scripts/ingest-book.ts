/**
 * Ingestão do Livro Básico do Naruto Shinobi no Sho em rule_entries (ADR-28).
 *
 *   node scripts/ingest-book.ts --pdf <arquivo.pdf> [--out <pasta>] [--dry-run]
 *
 * Com --dry-run, só escreve os relatórios. Sem ele, grava no Supabase de SUPABASE_URL com a
 * chave SUPABASE_SERVICE_ROLE_KEY: este é o único lugar do projeto que usa a service_role
 * (ADR-13). A chave vem só do ambiente e nunca aparece em logs nem em mensagens de erro.
 * O PDF fica fora do repositório; os relatórios também (padrão: uma pasta nova na pasta temporária).
 */
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { buildEntries } from './ingest/build.ts';
import type { BuildReport } from './ingest/build.ts';
import { readPdf } from './ingest/pdf.ts';
import { LIVRO_BASICO, RULESET } from './ingest/livro-basico.ts';
import { planUpsert } from './ingest/upsert.ts';

const BATCH = 200;

const envSchema = z.object({
  SUPABASE_URL: z.url(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
});

async function writeReports(dir: string, report: BuildReport) {
  await mkdir(dir, { recursive: true });
  const write = (name: string, value: unknown) => writeFile(join(dir, name), JSON.stringify(value, null, 2) + '\n');
  await write('invalid.json', report.invalid);
  await write('chakra.json', report.chakraMentions);
  await write('unknown-labels.json', report.unknownLabels);
  const byKind: Record<string, number> = {};
  for (const entry of report.entries) byKind[entry.kind] = (byKind[entry.kind] ?? 0) + 1;
  // Os textos do livro vão só para um arquivo local, para conferência; nunca para o console.
  await write('entries.json', report.entries);
  return byKind;
}

async function ingest(report: BuildReport) {
  const parsedEnv = envSchema.safeParse(process.env);
  if (!parsedEnv.success) {
    const names = [...new Set(parsedEnv.error.issues.map((i) => i.path.join('.')))];
    throw new Error(`Variáveis ausentes ou inválidas: ${names.join(', ')}.`);
  }
  const env = parsedEnv.data;
  const client = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

  const ruleset = await client.from('rulesets').select('id, language').eq('name', RULESET).single();
  if (ruleset.error) throw new Error(`Sistema de regras não encontrado: ${ruleset.error.code}`);
  const { id: rulesetId, language } = z.object({ id: z.uuid(), language: z.string() }).parse(ruleset.data);

  const ids = new Map<string, string>();
  for (const depth of planUpsert(report.entries)) {
    for (let i = 0; i < depth.length; i += BATCH) {
      const rows = depth.slice(i, i + BATCH).map((entry) => {
        const parentId = entry.parentPath === null ? null : ids.get(entry.parentPath);
        if (parentId === undefined) throw new Error(`Pai sem id: ${entry.parentPath ?? ''}`);
        return {
          ruleset_id: rulesetId,
          parent_id: parentId,
          kind: entry.kind,
          name: entry.name,
          source_path: entry.sourcePath,
          source: entry.source,
          data: entry.data,
          body: entry.body,
          language,
        };
      });
      const saved = await client.from('rule_entries').upsert(rows, { onConflict: 'ruleset_id,source_path' }).select('id, source_path');
      if (saved.error) throw new Error(`Falha ao gravar entradas: ${saved.error.code}`);
      for (const row of z.array(z.object({ id: z.uuid(), source_path: z.string() })).parse(saved.data)) {
        ids.set(row.source_path, row.id);
      }
    }
  }

  // Entradas que estão no banco e saíram do livro são só relatadas, nunca apagadas aqui.
  const stored: string[] = [];
  for (let from = 0; ; from += 1000) {
    const page = await client.from('rule_entries').select('source_path').eq('ruleset_id', rulesetId).range(from, from + 999);
    if (page.error) throw new Error(`Falha ao ler entradas: ${page.error.code}`);
    const paths = z.array(z.object({ source_path: z.string() })).parse(page.data).map((r) => r.source_path);
    stored.push(...paths);
    if (paths.length < 1000) break;
  }
  const current = new Set(report.entries.map((e) => e.sourcePath));
  return { saved: ids.size, stale: stored.filter((p) => !current.has(p)) };
}

async function main() {
  const { values } = parseArgs({
    options: { pdf: { type: 'string' }, out: { type: 'string' }, 'dry-run': { type: 'boolean', default: false } },
  });
  if (!values.pdf) throw new Error('Informe o PDF com --pdf <arquivo>.');
  // Sem --out, uma pasta nova e só do usuário a cada execução: um caminho fixo na pasta temporária
  // poderia ser criado antes por outro usuário da máquina, e os relatórios têm texto do livro.
  const out = values.out ?? (await mkdtemp(join(tmpdir(), 'rpgroup-ingest-')));

  const { pages, outline } = await readPdf(new Uint8Array(await readFile(values.pdf)));
  const report = buildEntries(pages, outline, LIVRO_BASICO);
  const byKind = await writeReports(out, report);
  console.log(`Entradas válidas: ${String(report.entries.length)} ${JSON.stringify(byKind)}`);
  console.log(`Inválidas: ${String(report.invalid.length)}; chakra para revisar: ${String(report.chakraMentions.length)}; rótulos desconhecidos: ${String(report.unknownLabels.length)}`);
  console.log(`Relatórios em ${out}`);

  if (report.unusedChakraExceptions.length > 0) {
    // Um caminho errado na lista revisada deixaria uma exceção sem efeito, sem ninguém perceber.
    throw new Error(`Exceções de chakra com caminho fora do livro: ${report.unusedChakraExceptions.join('; ')}`);
  }

  if (values['dry-run']) return;
  const { saved, stale } = await ingest(report);
  if (stale.length > 0) await writeFile(join(out, 'stale.json'), JSON.stringify(stale, null, 2) + '\n');
  console.log(`Gravadas: ${String(saved)}; no banco e fora do livro: ${String(stale.length)}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Falha na ingestão.');
  process.exitCode = 1;
});
