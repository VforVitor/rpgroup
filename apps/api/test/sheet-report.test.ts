import { describe, expect, it } from 'vitest';
import { formatSheetResult } from '../scripts/sheet-report.ts';
import { validateSheet } from '../src/systems/naruto-sns/sheet.ts';

const SHEET = {
  campaignLevel: 4,
  attributes: { strength: 0, dexterity: 4, agility: 3, perception: 0, intelligence: 2, vigor: 1, spirit: 2 },
  combatBases: { cc: 3, cd: 4, esq: 4, lm: 1 },
  skills: { acrobatics: 1, alertness: 2 },
  aptitudes: ['Acuidade', 'Reflexos'],
};

describe('formatSheetResult', () => {
  it('resume os valores e diz quando está tudo certo', () => {
    expect(formatSheetResult(validateSheet(SHEET))).toEqual([
      'Vitalidade 33, Chakra 16, Iniciativa 5',
      'CC 3 (Acuidade 7), CD 8, ESQ 8, LM 1',
      'Pontos: atributos 12/12, perícias 3/8, poder 4 disponíveis',
      'Nenhuma divergência nem regra quebrada.',
    ]);
  });

  it('lista divergências, com o motivo, e regras quebradas', () => {
    const sheet = { ...SHEET, skills: { acrobatics: 3 }, written: { esq: 7, skills: { medicine: 2 } } };
    expect(formatSheetResult(validateSheet(sheet)).slice(3)).toEqual([
      'Divergências (2):',
      '  - Esquiva: 7 na ficha, deveria ser 8 (Reflexos: +1)',
      '  - Medicina: 2 na ficha, deveria ser sem total',
      'Regras quebradas (1):',
      '  - Acrobacia: 3 pontos gastos; o limite no NC 4 é 2.',
    ]);
  });

  it('mostra os pontos concedidos pelo mestre e o motivo', () => {
    const sheet = { ...SHEET, grantedPoints: { attributes: 2, powers: 1, reason: 'sessão 1' } };
    expect(formatSheetResult(validateSheet(sheet)).slice(2, 4)).toEqual([
      'Pontos: atributos 12/14, perícias 3/8, poder 5 disponíveis',
      'Concedidos pelo mestre: 2 de atributo, 0 de perícia e 1 de poder (sessão 1)',
    ]);
  });

  it('mostra onde a ficha está fora do formato', () => {
    expect(formatSheetResult(validateSheet({ ...SHEET, campaignLevel: 3 }))).toEqual([
      'Ficha fora do formato:',
      expect.stringMatching(/^ {2}- campaignLevel: /),
    ]);
  });
});
