import { describe, expect, it } from 'vitest';
import { chakraCost } from '../src/systems/naruto-sns/chakra.ts';

describe('chakraCost', () => {
  it('segue a regra geral: o custo é o nível usado (Livro Básico, p. 86)', () => {
    expect(chakraCost({ levelUsed: 4, powerLevel: 4 })).toBe(4);
    expect(chakraCost({ levelUsed: 1, powerLevel: 9 })).toBe(1);
  });

  it('usar um efeito num nível acima do dele aumenta o custo (p. 92)', () => {
    // Orbe é de nível 2; com o poder no nível 4, pode ser usado no 2, 3 ou 4.
    expect(chakraCost({ levelUsed: 2, powerLevel: 4, effectLevel: 2 })).toBe(2);
    expect(chakraCost({ levelUsed: 3, powerLevel: 4, effectLevel: 2 })).toBe(3);
    expect(chakraCost({ levelUsed: 4, powerLevel: 4, effectLevel: 2 })).toBe(4);
  });

  it('usa o custo próprio da entrada no lugar da regra geral', () => {
    expect(chakraCost({ levelUsed: 5, powerLevel: 5, override: { fixed: 0 } })).toBe(0);
    expect(chakraCost({ levelUsed: 3, powerLevel: 6, override: { fixed: 1 } })).toBe(1);
  });

  it('recusa um nível usado acima do nível do poder ou abaixo do nível do efeito', () => {
    expect(() => chakraCost({ levelUsed: 5, powerLevel: 4 })).toThrow(/passar do nível do poder/);
    expect(() => chakraCost({ levelUsed: 1, powerLevel: 4, effectLevel: 2 })).toThrow(/menor que o nível do efeito/);
    // O custo próprio não dispensa os limites de nível.
    expect(() => chakraCost({ levelUsed: 5, powerLevel: 4, override: { fixed: 0 } })).toThrow(RangeError);
  });

  it('recusa níveis que não são inteiros a partir de 1', () => {
    for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => chakraCost({ levelUsed: bad, powerLevel: 4 })).toThrow(RangeError);
      expect(() => chakraCost({ levelUsed: 1, powerLevel: bad })).toThrow(RangeError);
      expect(() => chakraCost({ levelUsed: 1, powerLevel: 4, effectLevel: bad })).toThrow(RangeError);
    }
  });
});
