import type { ChakraOverride } from './entries.ts';

export type ChakraCostInput = {
  /** Nível em que o poder ou efeito é usado nesta ação. */
  levelUsed: number;
  /** Nível total do poder do personagem: o limite do nível usado (Livro Básico, p. 92). */
  powerLevel: number;
  /** Nível do efeito, quando houver: o mínimo do nível usado (Livro Básico, p. 92). */
  effectLevel?: number;
  /** Custo próprio da entrada, quando ela foge da regra geral (ADR-29). */
  override?: ChakraOverride;
};

function assertLevel(name: string, value: number) {
  if (!Number.isInteger(value) || value < 1) throw new RangeError(`${name} precisa ser um inteiro a partir de 1.`);
}

/**
 * Custo de chakra de um uso. Regra geral: igual ao nível usado (Livro Básico, p. 86).
 * Uma entrada com custo próprio usa esse valor no lugar da regra geral.
 */
export function chakraCost({ levelUsed, powerLevel, effectLevel, override }: ChakraCostInput): number {
  assertLevel('O nível usado', levelUsed);
  assertLevel('O nível do poder', powerLevel);
  if (levelUsed > powerLevel) throw new RangeError('O nível usado não pode passar do nível do poder.');
  if (effectLevel !== undefined) {
    assertLevel('O nível do efeito', effectLevel);
    if (levelUsed < effectLevel) throw new RangeError('O nível usado não pode ser menor que o nível do efeito.');
  }
  return override ? override.fixed : levelUsed;
}
