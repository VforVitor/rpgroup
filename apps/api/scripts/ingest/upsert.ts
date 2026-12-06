import type { BuiltEntry } from './build.ts';

/**
 * Agrupa as entradas por profundidade, do topo para baixo: cada grupo só é gravado depois
 * do anterior, para que o id de todo pai já exista quando os filhos forem gravados.
 */
export function planUpsert(entries: BuiltEntry[]): BuiltEntry[][] {
  const byDepth: BuiltEntry[][] = [];
  for (const entry of entries) (byDepth[entry.depth] ??= []).push(entry);
  return byDepth.filter((group) => group.length > 0);
}
