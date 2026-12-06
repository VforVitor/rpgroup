import { describe, expect, it } from 'vitest';
import { extractFields } from '../scripts/ingest/fields.ts';
import { line } from './ingest-helpers.ts';

describe('extractFields', () => {
  it('lê os campos de um efeito, com o dois-pontos dentro ou fora do negrito', () => {
    const lines = [
      line(500, ['Disponível para:'], ' Ninpou e todos os elementos básicos'),
      line(485, ['Ação:'], ' Padrão'),
      line(470, ['Alcance'], ': comum do poder'),
      line(455, ['Área de Efeito:'], ' Nuvem'),
      line(440, ['Duração:'], ' Instantânea'),
      line(410, 'Você cria um projétil.'),
    ];
    expect(extractFields('effect', lines)).toEqual({
      fields: { availableFor: 'Ninpou e todos os elementos básicos', action: 'Padrão', range: 'comum do poder', area: 'Nuvem', duration: 'Instantânea' },
      unknownLabels: [],
    });
  });

  it('continua o valor nas linhas do mesmo parágrafo e para no espaço entre parágrafos', () => {
    const lines = [
      line(500, ['Pré-requisitos'], ': Espírito 8 ou'),
      line(485, 'Inteligência 8.'),
      line(455, 'Benefício: texto que não é do campo.'),
    ];
    expect(extractFields('aptitude', lines).fields).toEqual({ prerequisite: 'Espírito 8 ou Inteligência 8' });
  });

  it('separa dois rótulos na mesma linha, e só o último continua na linha de baixo', () => {
    const lines = [
      line(500, ['Dano:'], ' ver texto', ['Custo de Chakra:'], ' 3'),
      line(485, ['Ação:'], ' Completa ', ['Alcance'], ': 5m e'),
      line(470, 'mais um pouco'),
    ];
    expect(extractFields('effect', lines)).toEqual({
      fields: { damage: 'ver texto', action: 'Completa', range: '5m e mais um pouco' },
      unknownLabels: ['Custo de Chakra'],
    });
  });

  it('para quando a próxima linha abre outro rótulo', () => {
    const lines = [line(500, ['Alvo:'], ' Uma criatura'), line(485, ['Dano:'], ' 2 por nível')];
    expect(extractFields('effect', lines).fields).toEqual({ target: 'Uma criatura', damage: '2 por nível' });
  });

  it('relata rótulos desconhecidos, mas não os que abrem parágrafos do texto', () => {
    const lines = [line(500, ['Custo de Chakra:'], ' metade'), line(470, ['Benefício'], ': algo'), line(440, ['Normal:'], ' algo')];
    expect(extractFields('effect', lines)).toEqual({ fields: {}, unknownLabels: ['Custo de Chakra'] });
  });

  it('ignora negrito sem dois-pontos e fica com a primeira ocorrência', () => {
    const lines = [line(500, ['Um destaque'], ' no meio do texto'), line(470, ['Dano:'], ' 4'), line(440, ['Dano:'], ' 8')];
    expect(extractFields('effect', lines).fields).toEqual({ damage: '4' });
  });

  it('não procura campos em tipos sem campos de texto', () => {
    expect(extractFields('rule', [line(500, ['Ação:'], ' Padrão')])).toEqual({ fields: {}, unknownLabels: [] });
    expect(extractFields('power', [line(500, ['Ação:'], ' Padrão')])).toEqual({ fields: {}, unknownLabels: [] });
  });
});
