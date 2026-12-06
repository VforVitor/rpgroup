import { describe, expect, it } from 'vitest';
import { classify } from '../scripts/ingest/classify.ts';

const APT = ['Aptidões', 'Descrições das Aptidões'];
const POW = ['Poderes', 'Descrições dos Poderes Comuns'];

describe('classify', () => {
  it('aptidão, com a categoria pela seção', () => {
    expect(classify([...APT, 'Aptidões de Combate', 'Acuidade'], false)).toEqual({
      kind: 'aptitude',
      name: 'Acuidade',
      data: { category: 'combate' },
    });
    expect(classify([...APT, 'Aptidões de Técnicas', 'Técnica Acelerada'], false).data).toEqual({ category: 'tecnica' });
    expect(classify([...APT, 'Aptidões Shinobi', 'Sensor'], false).data).toEqual({ category: 'shinobi' });
  });

  it('tira o [Meta] do nome e marca a aptidão', () => {
    expect(classify([...APT, 'Aptidões de Técnicas', 'Potencializar [Meta]'], false)).toEqual({
      kind: 'aptitude',
      name: 'Potencializar',
      data: { category: 'tecnica', meta: true },
    });
  });

  it('seções de texto entre as aptidões são regras', () => {
    expect(classify([...APT, 'Aptidões Shinobi', '- Exemplos de Clones -'], true).kind).toBe('rule');
    expect(classify([...APT, 'Aptidões Shinobi', 'Kyoudo Kyouka', 'Nível 2'], false).kind).toBe('rule');
    expect(classify([...APT, 'Aptidões de Combate'], true).kind).toBe('rule');
    expect(classify([...APT, 'Outra Seção', 'Algo'], false).kind).toBe('rule');
  });

  it('poder e efeito com o nível do grupo', () => {
    expect(classify([...POW, 'Raiton (Elemento Trovão)'], true)).toEqual({ kind: 'power', name: 'Raiton (Elemento Trovão)', data: {} });
    expect(classify([...POW, 'Raiton (Elemento Trovão)', 'Efeitos de Nível 2', 'Lâmina de Raios'], false)).toEqual({
      kind: 'effect',
      name: 'Lâmina de Raios',
      data: { level: 2 },
    });
    expect(classify([...POW, 'Ninpou (Arte Ninja)', 'Efeito de Nível 1', 'Canhão'], false).data).toEqual({ level: 1 });
    expect(classify([...POW, 'Ninpou (Arte Ninja)', 'Efeitos de Nível 2'], true).kind).toBe('rule');
  });

  it('técnicas de poderes sem níveis de efeito são efeitos; os grupos delas, regras', () => {
    expect(classify([...POW, 'Iryou Ninjutsu', 'Chakra no Mesu'], false)).toEqual({ kind: 'effect', name: 'Chakra no Mesu', data: {} });
    expect(classify([...POW, 'Fuuinjutsu (Selamento)', 'Selos Avançados'], true).kind).toBe('rule');
    expect(classify([...POW, 'Fuuinjutsu (Selamento)', 'Selos Avançados', 'Selo X'], false).kind).toBe('effect');
  });

  it('o resto do livro são regras', () => {
    expect(classify(['Atributos', 'Força'], false)).toEqual({ kind: 'rule', name: 'Força', data: {} });
    expect(classify(['Poderes', 'Comprando Poderes'], false).kind).toBe('rule');
    expect(classify(['Poderes'], true).kind).toBe('rule');
  });
});
