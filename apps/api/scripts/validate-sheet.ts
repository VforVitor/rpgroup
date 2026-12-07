/**
 * Valida uma ficha do Naruto Shinobi no Sho escrita em JSON (Fase 2, passo 7).
 *
 *   node scripts/validate-sheet.ts <ficha.json>
 *
 * Só lê o arquivo e escreve o resultado no terminal: não usa rede nem banco. Termina com código 1
 * se a ficha estiver fora do formato, com divergências ou com regras quebradas.
 */
import { readFile } from 'node:fs/promises';
import { validateSheet } from '../src/systems/naruto-sns/sheet.ts';
import { formatSheetResult } from './sheet-report.ts';

async function main() {
  const path = process.argv[2];
  if (!path) throw new Error('Informe a ficha: node scripts/validate-sheet.ts <ficha.json>');
  let input: unknown;
  try {
    input = JSON.parse(await readFile(path, 'utf8'));
  } catch {
    throw new Error('Não foi possível ler a ficha como JSON.');
  }
  const result = validateSheet(input);
  for (const line of formatSheetResult(result)) console.log(line);
  const clean = result.ok && result.report.divergences.length === 0 && result.report.violations.length === 0;
  if (!clean) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Falha ao validar a ficha.');
  process.exitCode = 1;
});
