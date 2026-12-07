import { describe, expect, it } from 'vitest';
import { ChakraCostNeedsText, chakraCost, chakraOverrideFromLabel } from '../src/systems/naruto-sns/chakra.ts';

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

  it('calcula as fórmulas pelo nível usado, como o Rasengan (pp. 121-123)', () => {
    // "1 por nível do poder": usado no nível 3 de um poder 5, custa 3.
    expect(chakraCost({ levelUsed: 3, powerLevel: 5, override: { perLevel: 1, plus: 0 } })).toBe(3);
    // "2 +1 por nível do poder" (Rasengan Elemental): no nível 9, custa 11.
    expect(chakraCost({ levelUsed: 9, powerLevel: 10, override: { perLevel: 1, plus: 2 } })).toBe(11);
    expect(chakraCost({ levelUsed: 2, powerLevel: 2, override: { perLevel: 3, plus: 1 } })).toBe(7);
  });

  it('não inventa um custo quando ele depende do texto do livro', () => {
    expect(() => chakraCost({ levelUsed: 2, powerLevel: 2, override: { seeText: true } })).toThrow(ChakraCostNeedsText);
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

describe('chakraOverrideFromLabel', () => {
  // Valores do rótulo "Custo de Chakra" como aparecem no Livro Básico.
  it.each([
    ['3', { fixed: 3 }],
    ['16', { fixed: 16 }],
    ['0', { fixed: 0 }],
    ['1 por nível do poder', { perLevel: 1, plus: 0 }],
    ['2 +1 por nível do poder', { perLevel: 1, plus: 2 }],
    ['2 + 1 por  nível do poder', { perLevel: 1, plus: 2 }],
    ['  1 POR NÍVEL DO PODER ', { perLevel: 1, plus: 0 }],
  ])('"%s" vira um custo calculável', (label, expected) => {
    expect(chakraOverrideFromLabel(label)).toEqual(expected);
  });

  it('"padrão do poder" é a regra geral: sem exceção', () => {
    expect(chakraOverrideFromLabel('padrão do poder')).toBeNull();
    expect(chakraOverrideFromLabel(' Padrão do Poder ')).toBeNull();
  });

  it.each([
    'ver texto',
    '1 (criação)',
    '3 + chakra do efeito de combustão',
    '1 para cada 2 de Vit curada',
    '1 por tarja na criação; 1/2 do nível do poder na',
    '4 + chakra do Ninjutsu (ver texto)',
    '1 por nível do poder e mais',
    '-1',
    '',
  ])('"%s" depende do texto: não é calculado', (label) => {
    expect(chakraOverrideFromLabel(label)).toEqual({ seeText: true });
  });
});
