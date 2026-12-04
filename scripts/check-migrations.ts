/**
 * Guarda das migrações (CLAUDE.md: migração commitada nunca é editada).
 * Compara o branch com a main e falha se uma migração que já está na main foi
 * alterada, removida ou renomeada, ou se uma migração nova tem nome inválido ou
 * timestamp anterior à última migração da main (ela rodaria fora de ordem).
 *
 * Uso: node scripts/check-migrations.ts [ref-da-main]   (padrão: origin/main)
 */
import { execFileSync } from 'node:child_process';

export const MIGRATIONS_DIR = 'supabase/migrations';
const NAME = /^(\d{14})_[a-z0-9_]+\.sql$/;

export type Change = { status: string; path: string; oldPath?: string };

/** Lê a saída de `git diff --name-status`. */
export function parseNameStatus(output: string): Change[] {
  return output
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => {
      const [status = '', first = '', second] = line.split('\t');
      // Renomeação e cópia: "R100<tab>antigo<tab>novo".
      return second === undefined ? { status, path: first } : { status, path: second, oldPath: first };
    });
}

function fileName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

export function findViolations(changes: Change[], mainMigrations: string[]): string[] {
  const onMain = new Set(mainMigrations.map(fileName));
  const latestOnMain = [...onMain].sort().at(-1);
  const violations: string[] = [];

  for (const change of changes) {
    const kind = change.status.charAt(0);
    const name = fileName(change.path);

    if (kind !== 'A') {
      // M, D, R, C, T...: qualquer coisa além de adicionar mexe em uma migração existente.
      const touched = change.oldPath ? fileName(change.oldPath) : name;
      if (onMain.has(touched) || kind !== 'C') {
        violations.push(`${touched}: migração existente foi alterada (${change.status}). Crie uma migração nova.`);
        continue;
      }
    }

    const match = NAME.exec(name);
    if (!match) {
      violations.push(`${name}: nome fora do padrão AAAAMMDDHHMMSS_nome_em_snake_case.sql.`);
      continue;
    }
    if (latestOnMain && name <= latestOnMain) {
      violations.push(`${name}: timestamp anterior à última migração da main (${latestOnMain}); rodaria fora de ordem.`);
    }
  }
  return violations;
}

function git(args: string[]): string {
  return execFileSync('git', args, { encoding: 'utf8' });
}

/** Roda a checagem contra `base` e devolve o código de saída. */
export function run(base: string): number {
  const diff = git(['diff', '--name-status', '--find-renames', `${base}...HEAD`, '--', MIGRATIONS_DIR]);
  const mainFiles = git(['ls-tree', '--name-only', base, `${MIGRATIONS_DIR}/`])
    .split('\n')
    .filter((line) => line.endsWith('.sql'));

  const violations = findViolations(parseNameStatus(diff), mainFiles);
  if (violations.length > 0) {
    console.error(`Problemas nas migrações em relação a ${base}:`);
    for (const violation of violations) console.error(`- ${violation}`);
    return 1;
  }
  console.log(`Migrações ok em relação a ${base}.`);
  return 0;
}

if (import.meta.main) {
  process.exit(run(process.argv[2] ?? 'origin/main'));
}
