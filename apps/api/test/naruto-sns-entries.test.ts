import { describe, expect, it } from 'vitest';
import { parseEntryData } from '../src/systems/naruto-sns/entries.ts';

// Valores no formato do livro, escritos à mão (não copiados do PDF).
const orbe = {
  level: 2,
  availableFor: 'Ninpou e todos os elementos básicos',
  action: 'Padrão',
  range: 'comum do poder',
  target: 'Uma criatura',
  area: 'Nuvem',
  damage: 'comum do poder',
  duration: 'Instantânea',
};

describe('parseEntryData', () => {
  it('aceita um efeito com todos os campos', () => {
    expect(parseEntryData('effect', orbe)).toEqual({ ok: true, kind: 'effect', data: orbe });
  });

  it('aceita entradas sem campo nenhum, porque o livro nem sempre os traz', () => {
    for (const kind of ['power', 'effect', 'aptitude', 'rule']) {
      expect(parseEntryData(kind, {})).toEqual({ ok: true, kind, data: {} });
    }
  });

  it('aceita uma aptidão com categoria, pré-requisito e [Meta]', () => {
    const data = { category: 'tecnica', prerequisite: 'Destreza 3.', meta: true };
    expect(parseEntryData('aptitude', data)).toEqual({ ok: true, kind: 'aptitude', data });
  });

  it('aceita custo de chakra próprio em poderes e efeitos, inclusive zero', () => {
    expect(parseEntryData('power', { chakraCost: { fixed: 0 } }).ok).toBe(true);
    expect(parseEntryData('effect', { level: 3, chakraCost: { fixed: 1 } }).ok).toBe(true);
  });

  it('aceita o custo como fórmula pelo nível usado ou dependente do texto', () => {
    expect(parseEntryData('effect', { chakraCost: { perLevel: 1, plus: 2 } }).ok).toBe(true);
    expect(parseEntryData('effect', { chakraCost: { seeText: true } }).ok).toBe(true);
  });

  it('recusa custos malformados', () => {
    for (const chakraCost of [
      { perLevel: 0, plus: 0 },
      { perLevel: 1 },
      { perLevel: 1, plus: -1 },
      { perLevel: 1.5, plus: 0 },
      { seeText: false },
      { fixed: 1, perLevel: 1, plus: 0 },
      { fixed: 1, seeText: true },
      {},
    ]) {
      expect(parseEntryData('effect', { chakraCost }).ok, JSON.stringify(chakraCost)).toBe(false);
    }
  });

  it('recusa campos desconhecidos, sinal de erro na extração', () => {
    const result = parseEntryData('effect', { ...orbe, custo: 2 });
    expect(result).toEqual({ ok: false, problems: [expect.stringMatching(/custo/)] });
    expect(parseEntryData('rule', { level: 1 }).ok).toBe(false);
    expect(parseEntryData('aptitude', { chakraCost: { fixed: 1 } }).ok).toBe(false);
    expect(parseEntryData('effect', { chakraCost: { fixed: 1, half: true } }).ok).toBe(false);
  });

  it('recusa tipos e valores errados', () => {
    expect(parseEntryData('effect', { level: '2' }).ok).toBe(false);
    expect(parseEntryData('effect', { level: 0 }).ok).toBe(false);
    expect(parseEntryData('effect', { level: 1.5 }).ok).toBe(false);
    expect(parseEntryData('effect', { action: '   ' }).ok).toBe(false);
    expect(parseEntryData('aptitude', { category: 'magia' }).ok).toBe(false);
    expect(parseEntryData('power', { chakraCost: { fixed: -1 } }).ok).toBe(false);
    expect(parseEntryData('power', null).ok).toBe(false);
    expect(parseEntryData('power', []).ok).toBe(false);
  });

  it('diz qual campo está errado', () => {
    expect(parseEntryData('effect', { level: 0, damage: 7 })).toEqual({
      ok: false,
      problems: [expect.stringMatching(/^level: /), expect.stringMatching(/^damage: /)],
    });
  });

  it('recusa tipos de entrada desconhecidos, inclusive nomes herdados de Object', () => {
    expect(parseEntryData('creature', {})).toEqual({ ok: false, problems: ['tipo de entrada desconhecido: creature'] });
    expect(parseEntryData('toString', {}).ok).toBe(false);
    expect(parseEntryData('__proto__', {}).ok).toBe(false);
  });

  it('tira espaços das pontas dos textos', () => {
    expect(parseEntryData('effect', { action: ' Padrão ' })).toEqual({ ok: true, kind: 'effect', data: { action: 'Padrão' } });
  });
});
