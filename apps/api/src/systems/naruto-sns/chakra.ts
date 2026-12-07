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

/** O custo da entrada depende do texto do livro e não tem cálculo. */
export class ChakraCostNeedsText extends Error {
  constructor() {
    super('O custo de chakra desta entrada depende do texto do livro.');
    this.name = 'ChakraCostNeedsText';
  }
}

function assertLevel(name: string, value: number) {
  if (!Number.isInteger(value) || value < 1) throw new RangeError(`${name} precisa ser um inteiro a partir de 1.`);
}

/**
 * Custo de chakra de um uso. Regra geral: igual ao nível usado (Livro Básico, p. 86).
 * Uma entrada com custo próprio usa esse valor ou essa fórmula no lugar da regra geral; nas
 * fórmulas do livro, "por nível do poder" é por nível usado na ação.
 */
export function chakraCost({ levelUsed, powerLevel, effectLevel, override }: ChakraCostInput): number {
  assertLevel('O nível usado', levelUsed);
  assertLevel('O nível do poder', powerLevel);
  if (levelUsed > powerLevel) throw new RangeError('O nível usado não pode passar do nível do poder.');
  if (effectLevel !== undefined) {
    assertLevel('O nível do efeito', effectLevel);
    if (levelUsed < effectLevel) throw new RangeError('O nível usado não pode ser menor que o nível do efeito.');
  }
  if (!override) return levelUsed;
  if ('fixed' in override) return override.fixed;
  if ('perLevel' in override) return override.perLevel * levelUsed + override.plus;
  throw new ChakraCostNeedsText();
}

/**
 * Lê o valor do rótulo "Custo de Chakra" do livro. Devolve null quando o livro manda seguir a
 * regra geral ("padrão do poder"); o que não for número nem fórmula conhecida vira `seeText`.
 */
export function chakraOverrideFromLabel(value: string): ChakraOverride | null {
  const text = value.trim().toLocaleLowerCase('pt-BR').replace(/\s+/g, ' ');
  if (text === 'padrão do poder') return null;
  if (/^\d+$/.test(text)) return { fixed: Number(text) };
  const formula = /^(?:(\d+) ?\+ ?)?(\d+) por nível do poder$/.exec(text);
  if (formula) return { perLevel: Number(formula[2]), plus: Number(formula[1] ?? 0) };
  return { seeText: true };
}
