import { describe, expect, it } from 'vitest';
import { summarizeSheet, validateSheet, type Sheet, type SheetReport } from '../src/systems/naruto-sns/sheet.ts';

/**
 * A ficha do exemplo do Livro Básico (Uchiha Sasuke, NC 4, p. 21-24), com os totais como o livro
 * escreve. Se a validação estiver certa, ela não aponta nada nesta ficha.
 */
const SASUKE = {
  campaignLevel: 4,
  attributes: { strength: 0, dexterity: 4, agility: 3, perception: 0, intelligence: 2, vigor: 1, spirit: 2 },
  combatBases: { cc: 3, cd: 4, esq: 4, lm: 1 },
  skills: { acrobatics: 1, culture: 1, disguise: 1, escape: 1, stealth: 1, sleightOfHand: 1, alertness: 2 },
  aptitudes: ['Elemento Natural: Katon', 'Acuidade', 'Reflexos', 'Velocista', 'Especialista: Arremesso'],
  written: {
    vitality: 33,
    chakra: 16,
    cc: 3,
    ccAcuidade: 7,
    cd: 8,
    esq: 8,
    lm: 1,
    initiative: 5,
    skills: {
      acrobatics: 3,
      art: 1,
      athletics: 0,
      naturalSciences: 1,
      concentration: 1,
      culture: 2,
      disguise: 1,
      escape: 3,
      stealth: 3,
      animalHandling: null,
      mechanisms: null,
      medicine: null,
      occultism: null,
      sleightOfHand: 3,
      search: 0,
      alertness: 2,
      tracking: 0,
      poisons: null,
    },
  },
} satisfies Sheet;

type Input = Omit<Sheet, 'written' | 'skills' | 'aptitudes'> & Partial<Pick<Sheet, 'written' | 'skills' | 'aptitudes'>>;

function report(sheet: Input): SheetReport {
  const result = validateSheet(sheet);
  if (!result.ok) throw new Error(result.problems.join('\n'));
  return result.report;
}

const rules = (sheet: Input) => report(sheet).violations.map((v) => v.rule);
const SASUKE_INPUTS: Input = {
  campaignLevel: SASUKE.campaignLevel,
  attributes: SASUKE.attributes,
  combatBases: SASUKE.combatBases,
  skills: SASUKE.skills,
  aptitudes: SASUKE.aptitudes,
};

describe('validateSheet: o exemplo do livro', () => {
  it('a ficha do Sasuke bate inteira com o cálculo, sem divergências nem regras quebradas', () => {
    expect(report(SASUKE)).toMatchObject({ divergences: [], violations: [] });
  });

  it('recalcula energias, habilidades, perícias e iniciativa', () => {
    const { computed } = report(SASUKE_INPUTS);
    expect(computed.vitality).toBe(33);
    expect(computed.chakra).toBe(16);
    expect(computed.combat).toEqual({ cc: 3, ccAcuidade: 7, cd: 8, esq: 8, lm: 1 });
    expect(computed.skills).toEqual(SASUKE.written.skills);
    expect(computed.initiative).toBe(5);
    expect(computed.points).toEqual({
      attributes: { spent: 12, available: 12, granted: 0 },
      skills: { spent: 8, available: 8, granted: 0 },
      powers: { available: 4, granted: 0 },
    });
  });
});

describe('validateSheet: cálculos', () => {
  it('Vitalidade = 10 + 3×Vigor + 5×NC; Chakra = 10 + 3×Espírito (p. 21)', () => {
    const sheet = { ...SASUKE_INPUTS, campaignLevel: 8, attributes: { ...SASUKE.attributes, vigor: 5, spirit: 7 } };
    expect(report(sheet).computed).toMatchObject({ vitality: 65, chakra: 31 });
  });

  it('Chakra Expandido soma 50%, arredondado para cima', () => {
    const even = { ...SASUKE_INPUTS, aptitudes: ['Chakra Expandido'] };
    expect(report(even).computed.chakra).toBe(24);
    const odd = { ...even, attributes: { ...SASUKE.attributes, spirit: 1 } };
    expect(report(odd).computed.chakra).toBe(20); // 13 + 7
  });

  it('Intuição soma 1 em Ler Movimento; sem Reflexos nem Acuidade, nada muda', () => {
    const { combat } = report({ ...SASUKE_INPUTS, aptitudes: ['Intuição'] }).computed;
    expect(combat).toEqual({ cc: 3, cd: 8, esq: 7, lm: 2 });
  });

  it('Diligente soma 3 na Iniciativa (p. 63)', () => {
    expect(report({ ...SASUKE_INPUTS, aptitudes: ['Diligente'] }).computed.initiative).toBe(8);
    const sheet = { ...SASUKE_INPUTS, aptitudes: ['Diligente'], written: { initiative: 5 } };
    expect(report(sheet).divergences).toEqual([{ field: 'initiative', label: 'Iniciativa', written: 5, expected: 8, note: 'Diligente: +3' }]);
  });

  it('reconhece as aptidões sem diferença de acentos e maiúsculas', () => {
    const { combat } = report({ ...SASUKE_INPUTS, aptitudes: ['intuicao', 'REFLEXOS', ' acuidade '] }).computed;
    expect(combat).toEqual({ cc: 3, ccAcuidade: 7, cd: 8, esq: 8, lm: 2 });
  });

  it('perícia: metade do atributo, arredondada para cima, mais os pontos; treinada sem pontos fica sem total', () => {
    const { skills } = report({ ...SASUKE_INPUTS, skills: { medicine: 1 } }).computed;
    expect(skills.medicine).toBe(2); // 1 + metade de Inteligência 2
    expect(skills.acrobatics).toBe(2); // 0 + metade de Agilidade 3, para cima
    expect(skills.mechanisms).toBeNull();
  });
});

describe('validateSheet: divergências com a ficha escrita', () => {
  it('aponta cada valor escrito errado, com o esperado e o motivo', () => {
    const sheet = {
      ...SASUKE,
      written: { ...SASUKE.written, vitality: 30, esq: 7, ccAcuidade: 3, skills: { ...SASUKE.written.skills, stealth: 2, mechanisms: 1 } },
    };
    expect(report(sheet).divergences).toEqual([
      { field: 'vitality', label: 'Vitalidade', written: 30, expected: 33 },
      { field: 'esq', label: 'Esquiva', written: 7, expected: 8, note: 'Reflexos: +1' },
      { field: 'ccAcuidade', label: 'Combate Corporal com Acuidade', written: 3, expected: 7, note: 'Acuidade: Valor Base + Destreza' },
      { field: 'skills.stealth', label: 'Furtividade', written: 2, expected: 3 },
      { field: 'skills.mechanisms', label: 'Mecanismos', written: 1, expected: null },
    ]);
  });

  it('aponta uma perícia treinada escrita sem total quando ela recebeu pontos', () => {
    const sheet = { ...SASUKE_INPUTS, skills: { medicine: 1 }, written: { skills: { medicine: null } } };
    expect(report(sheet).divergences).toEqual([{ field: 'skills.medicine', label: 'Medicina', written: null, expected: 2 }]);
  });

  it('aponta um CC com Acuidade escrito sem a aptidão', () => {
    const sheet = { ...SASUKE, aptitudes: ['Reflexos'] };
    expect(report(sheet).divergences).toEqual([
      { field: 'ccAcuidade', label: 'Combate Corporal com Acuidade', written: 7, expected: null },
    ]);
  });

  it('só compara o que foi escrito', () => {
    expect(report({ ...SASUKE_INPUTS, written: { chakra: 16 } }).divergences).toEqual([]);
    expect(report({ ...SASUKE_INPUTS, written: { chakra: 15 } }).divergences.map((d) => d.field)).toEqual(['chakra']);
  });
});

describe('validateSheet: regras de criação', () => {
  it('pontos de atributo e de perícia acima da Tabela de Evolução', () => {
    expect(rules({ ...SASUKE_INPUTS, attributes: { ...SASUKE.attributes, strength: 1 } })).toEqual(['points.attributes']);
    expect(rules({ ...SASUKE_INPUTS, skills: { ...SASUKE.skills, art: 1 } })).toEqual(['points.skills']);
    // Gastar menos que o disponível não quebra regra.
    expect(rules({ ...SASUKE_INPUTS, skills: {} })).toEqual([]);
  });

  it('pontos concedidos pelo mestre somam ao disponível, e a mensagem diz de onde vêm', () => {
    const extra = { ...SASUKE_INPUTS, attributes: { ...SASUKE.attributes, agility: 4, perception: 1 } };
    expect(rules(extra)).toEqual(['points.attributes']);
    const granted = { ...extra, grantedPoints: { attributes: 2, skills: 0, powers: 0, reason: 'mestre, depois da sessão 1' } };
    expect(report(granted)).toMatchObject({
      violations: [],
      computed: { points: { attributes: { spent: 14, available: 14, granted: 2 } } },
      grantedReason: 'mestre, depois da sessão 1',
    });
    const tooMuch = { ...granted, attributes: { ...extra.attributes, intelligence: 3 } };
    expect(report(tooMuch).violations).toEqual([
      { rule: 'points.attributes', message: '15 pontos gastos em atributos; o NC 4 dá 12, mais 2 do mestre.' },
    ]);
    const skills = { ...SASUKE_INPUTS, skills: { ...SASUKE.skills, art: 1 }, grantedPoints: { attributes: 0, skills: 1, powers: 0, reason: 'treino' } };
    expect(rules(skills)).toEqual([]);
  });

  it('pontos de poder: os da Tabela de Evolução mais os concedidos pelo mestre (p. 31)', () => {
    expect(report(SASUKE_INPUTS).computed.points.powers).toEqual({ available: 4, granted: 0 });
    const nc20 = {
      ...SASUKE_INPUTS,
      campaignLevel: 20,
      attributes: { strength: 15, dexterity: 16, agility: 16, perception: 15, intelligence: 15, vigor: 15, spirit: 16 },
    };
    expect(report(nc20).computed.points.powers).toEqual({ available: 40, granted: 0 });
    const granted = { ...SASUKE_INPUTS, grantedPoints: { attributes: 0, skills: 0, powers: 2, reason: 'sessão 3' } };
    expect(report(granted).computed.points.powers).toEqual({ available: 6, granted: 2 });
  });

  it('atributo acima do NC ou abaixo do mínimo da tabela', () => {
    expect(rules({ ...SASUKE_INPUTS, attributes: { ...SASUKE.attributes, dexterity: 5, agility: 2 } })).toEqual(['attributes.max']);
    // NC 5: 18 pontos e mínimo 1; Força e Percepção 0 ficam abaixo.
    const nc5 = { ...SASUKE_INPUTS, campaignLevel: 5, attributes: { ...SASUKE.attributes, dexterity: 5, intelligence: 5, vigor: 2 } };
    expect(rules(nc5)).toEqual(['attributes.min', 'attributes.min']);
  });

  it('valores base que não somam 12 ou que mudam mais de 2 pontos de lugar', () => {
    expect(rules({ ...SASUKE_INPUTS, combatBases: { cc: 4, cd: 4, esq: 2, lm: 2 } })).toEqual([]);
    expect(rules({ ...SASUKE_INPUTS, combatBases: { cc: 5, cd: 3, esq: 3, lm: 1 } })).toEqual([]);
    expect(rules({ ...SASUKE_INPUTS, combatBases: { cc: 6, cd: 3, esq: 3, lm: 0 } })).toEqual(['combatBases']);
    expect(rules({ ...SASUKE_INPUTS, combatBases: { cc: 4, cd: 4, esq: 3, lm: 2 } })).toEqual(['combatBases']);
  });

  it('pontos numa perícia acima da metade do NC, arredondada para baixo', () => {
    expect(rules({ ...SASUKE_INPUTS, skills: { acrobatics: 3 } })).toEqual(['skills.limit']);
    const nc5 = { ...SASUKE_INPUTS, campaignLevel: 5, attributes: { ...SASUKE.attributes, strength: 1, perception: 1, dexterity: 5, intelligence: 4 } };
    expect(rules({ ...nc5, skills: { acrobatics: 2 } })).toEqual([]);
    expect(rules({ ...nc5, skills: { acrobatics: 3 } })).toEqual(['skills.limit']);
  });

  it('Venefício só com Químico e nunca no NC 4', () => {
    expect(rules({ ...SASUKE_INPUTS, skills: { poisons: 1 }, aptitudes: ['Químico'] })).toEqual(['skills.poisons']);
    const nc6 = {
      ...SASUKE_INPUTS,
      campaignLevel: 6,
      attributes: { strength: 1, dexterity: 6, agility: 5, perception: 1, intelligence: 4, vigor: 3, spirit: 4 },
    };
    expect(rules({ ...nc6, skills: { poisons: 1 } })).toEqual(['skills.poisons']);
    expect(rules({ ...nc6, skills: { poisons: 1 }, aptitudes: ['Quimico'] })).toEqual([]);
  });

  it('Acuidade pede Destreza 3', () => {
    const weak = { ...SASUKE_INPUTS, attributes: { ...SASUKE.attributes, dexterity: 2, strength: 2 } };
    expect(rules(weak)).toEqual(['aptitudes.prerequisite']);
  });

  it('as mensagens dizem o valor e o limite', () => {
    const { violations } = report({ ...SASUKE_INPUTS, skills: { acrobatics: 3 } });
    expect(violations[0]?.message).toBe('Acrobacia: 3 pontos gastos; o limite no NC 4 é 2.');
  });
});

describe('validateSheet: formato', () => {
  it.each([
    ['sem NC', { ...SASUKE, campaignLevel: undefined }],
    ['NC fora da tabela', { ...SASUKE, campaignLevel: 21 }],
    ['atributo negativo', { ...SASUKE, attributes: { ...SASUKE.attributes, vigor: -1 } }],
    ['atributo que falta', { ...SASUKE, attributes: { strength: 0 } }],
    ['atributo desconhecido', { ...SASUKE, attributes: { ...SASUKE.attributes, sorte: 1 } }],
    ['perícia desconhecida', { ...SASUKE, skills: { voo: 1 } }],
    ['pontos fracionados', { ...SASUKE, skills: { acrobatics: 1.5 } }],
    ['campo a mais', { ...SASUKE, nivel: 4 }],
    ['valor escrito em texto', { ...SASUKE, written: { vitality: '33' } }],
    ['lista em vez de ficha', [SASUKE]],
    ['pontos concedidos sem motivo', { ...SASUKE, grantedPoints: { attributes: 2 } }],
    ['pontos concedidos negativos', { ...SASUKE, grantedPoints: { attributes: -2, reason: 'x' } }],
    ['pontos de poder negativos', { ...SASUKE, grantedPoints: { powers: -1, reason: 'x' } }],
  ])('recusa: %s', (_case, input) => {
    const result = validateSheet(input);
    expect(result.ok).toBe(false);
  });

  it('diz onde está o problema', () => {
    const result = validateSheet({ ...SASUKE, attributes: { ...SASUKE.attributes, vigor: -1 } });
    expect(result).toEqual({ ok: false, problems: [expect.stringMatching(/^attributes\.vigor: /)] });
  });

  it('perícias e aptidões podem faltar', () => {
    const bare = { campaignLevel: 4, attributes: SASUKE.attributes, combatBases: SASUKE.combatBases };
    expect(validateSheet(bare).ok).toBe(true);
  });
});

describe('summarizeSheet', () => {
  it('o exemplo do livro: o NC e os valores calculados, não os escritos', () => {
    expect(summarizeSheet({ ...SASUKE_INPUTS, written: { vitality: 99, chakra: 99, initiative: 99 } })).toEqual([
      { label: 'NC', value: 4 },
      { label: 'Vitalidade', value: 33 },
      { label: 'Chakra', value: 16 },
      { label: 'Iniciativa', value: 5 },
    ]);
  });

  it.each([
    ['sem ficha', null],
    ['ficha de outro formato', { formato: 'velho' }],
    ['NC fora do intervalo', { ...SASUKE_INPUTS, campaignLevel: 3 }],
  ])('%s: null', (_case, sheet) => {
    expect(summarizeSheet(sheet)).toBeNull();
  });
});
