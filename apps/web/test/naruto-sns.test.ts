import { describe, expect, it } from 'vitest';
import { displayFields, sheetSummary } from '../src/systems/naruto-sns.ts';

const cost = (chakraCost: unknown) => displayFields({ chakraCost }).find((f) => f.label === 'Custo de Chakra')?.value;

describe('displayFields: custo de chakra (ADR-29)', () => {
  it('mostra o custo fixo, inclusive zero', () => {
    expect(cost({ fixed: 3 })).toBe('3');
    expect(cost({ fixed: 0 })).toBe('0');
  });

  it('mostra as fórmulas pelo nível usado', () => {
    expect(cost({ perLevel: 1, plus: 0 })).toBe('1 por nível usado');
    expect(cost({ perLevel: 1, plus: 2 })).toBe('2 + 1 por nível usado');
  });

  it('manda ler o texto quando o custo depende dele', () => {
    expect(cost({ seeText: true })).toBe('ver texto');
  });

  it('não mostra nada sem custo próprio ou com um valor que não entende', () => {
    expect(cost(undefined)).toBeUndefined();
    expect(cost(null)).toBeUndefined();
    expect(cost('3')).toBeUndefined();
    expect(cost({ perLevel: 1 })).toBeUndefined();
    expect(cost({ seeText: 'sim' })).toBeUndefined();
  });

  it('vem depois dos outros campos', () => {
    expect(displayFields({ level: 4, duration: 'Sustentada', chakraCost: { fixed: 3 } }).map((f) => f.label)).toEqual([
      'Nível',
      'Duração',
      'Custo de Chakra',
    ]);
  });
});

describe('sheetSummary', () => {
  it('mostra os pontos de poder disponíveis quando a API manda', () => {
    const points = { attributes: { spent: 14, available: 14 }, skills: { spent: 8, available: 8 } };
    expect(sheetSummary({ points })[2]).toBe('Pontos: atributos 14/14 · perícias 8/8');
    expect(sheetSummary({ points: { ...points, powers: { available: 6, granted: 2 } } })[2]).toBe(
      'Pontos: atributos 14/14 · perícias 8/8 · poder 6 disponíveis',
    );
  });
});
