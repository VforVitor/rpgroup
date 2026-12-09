// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { sheetFromXlsx } from '../src/systems/naruto-sns-xlsx.ts';
import { readXlsx } from '../src/xlsx.ts';
import { buildXlsx, type FixtureSheet } from './xlsx-fixture.ts';

/** O modelo de ficha da mesa, com valores inventados. As linhas com "*" são as perícias treinadas. */
function template(main: Record<string, string | number> = {}, powers: Record<string, string | number> = {}): FixtureSheet[] {
  return [
    { name: 'DATABOOK', cells: { A1: 'Capa' } },
    {
      name: 'PRINCIPAL',
      cells: {
        N2: 'NÍVEL DE CAMPANHA (NC)',
        N3: 5,
        D13: 'FORÇA', F13: 'DESTREZA', H13: 'AGILIDADE', J13: 'PERCEPÇÃO', L13: 'VIGOR', N13: 'INTELIGÊNCIA', P13: 'ESPÍRITO',
        D14: 1, F14: 4, H14: 2, J14: 1, L14: 3, N14: 4, P14: 3,
        B28: 'CC', B29: 'CD', B30: 'ESQ', B31: 'LM',
        F28: 4, F29: 4, F30: 3, F31: 1,
        B36: 'ACROBACIA', B37: 'ARTE', B38: 'ATLETISMO', B39: 'CIÊNCIA NATURAIS', B40: 'CONCENTRAÇÃO', B41: 'CULTURA',
        B42: 'DISFARCE', B43: 'ESCAPAR', B44: 'FURTIVIDADE', B45: '*LIDAR COM ANIMAIS', B46: '*MECANISMO', B47: '*MEDICINA',
        B48: '*OCULTISMO', B49: 'PRESTIDIGITAÇÃO', B50: 'PROCURAR', B51: 'PRONTIDÃO', B52: 'RASTREAR', B53: '**VENEFÍCIO',
        G36: 1, G37: 0, G38: 0, G39: 0, G40: 2, G41: 0, G42: 0, G43: 0, G44: 0, G45: 0, G46: 0, G47: 0,
        G48: 1, G49: 2, G50: 0, G51: 2, G52: 0, G53: 0,
        ...main,
      },
    },
    {
      name: 'PODERES E APTIDÕES',
      cells: {
        B17: 'APTIDÕES',
        B18: 'NOME',
        B19: 'ACUIDADE',
        B20: 'MAESTRIA (VERSATILIDADE)',
        B21: 'ESPECIALISTA (ARREMESSO)',
        B23: 'DILIGENTE',
        B24: 'NC 6 | TALENTO NATURAL',
        B25: 'NC 15 | SAQUE RÁPIDO',
        B26: 'APTIDÃO',
        B27: 'APTIDÃO',
        ...powers,
      },
    },
  ];
}

const convert = async (sheets: FixtureSheet[]) => sheetFromXlsx(await readXlsx(buildXlsx(sheets)));

describe('sheetFromXlsx (modelo de ficha da mesa)', () => {
  it('lê o NC, os atributos, os valores base, as perícias com pontos e as aptidões', async () => {
    const result = await convert(template());
    expect(result).toEqual({
      ok: true,
      sheet: {
        campaignLevel: 5,
        attributes: { strength: 1, dexterity: 4, agility: 2, perception: 1, vigor: 3, intelligence: 4, spirit: 3 },
        combatBases: { cc: 4, cd: 4, esq: 3, lm: 1 },
        skills: { acrobatics: 1, concentration: 2, occultism: 1, sleightOfHand: 2, alertness: 2 },
        aptitudes: ['Acuidade', 'Maestria', 'Especialista', 'Diligente'],
      },
      notes: [
        'Poderes e técnicas não vêm da planilha: escolha as técnicas na busca do livro.',
        'Aptidões planejadas ficaram de fora (a ficha guarda só o estado atual): Talento Natural, Saque Rápido.',
        'Se o mestre concedeu pontos além da Tabela de Evolução, informe-os antes de salvar, ou a validação vai acusar pontos demais.',
      ],
    });
  });

  it('cada perícia vem da sua linha, mesmo fora da ordem do app', async () => {
    const result = await convert(template({ G36: 0, G40: 0, G48: 0, G49: 0, G51: 0, G39: 3, G45: 1, G53: 2, G52: 4 }));
    expect(result.ok && result.sheet.skills).toEqual({ naturalSciences: 3, animalHandling: 1, tracking: 4, poisons: 2 });
  });

  it('células vazias valem zero, e "4.0" vale 4', async () => {
    const cells = template({ D14: '', G36: '4.0' })[1]?.cells ?? {};
    delete cells.D14;
    const result = await convert([template()[0] as FixtureSheet, { name: 'PRINCIPAL', cells }, template()[2] as FixtureSheet]);
    expect(result.ok && result.sheet.attributes).toMatchObject({ strength: 0 });
    expect(result.ok && result.sheet.skills).toMatchObject({ acrobatics: 4 });
  });

  it('nomes de aptidão ficam com maiúscula só no começo das palavras, menos nas preposições', async () => {
    const result = await convert(template({}, { B19: 'CHAKRA DE VENTO', B20: 'saque rápido', B21: 'APTIDÃO', B23: 'APTIDÃO', B24: 'APTIDÃO', B25: 'APTIDÃO' }));
    expect(result.ok && result.sheet.aptitudes).toEqual(['Chakra de Vento', 'Saque Rápido']);
  });

  it('sem aptidões planejadas, não há aviso sobre elas', async () => {
    const result = await convert(template({}, { B24: 'APTIDÃO', B25: 'APTIDÃO' }));
    expect(result.ok && result.notes.some((n) => n.includes('planejadas'))).toBe(false);
  });

  it.each([
    ['sem a aba PRINCIPAL', () => template().filter((s) => s.name !== 'PRINCIPAL')],
    ['sem a aba PODERES E APTIDÕES', () => template().filter((s) => s.name !== 'PODERES E APTIDÕES')],
    ['outro rótulo no lugar de FORÇA', () => template({ D13: 'POTÊNCIA' })],
    ['outro rótulo no lugar do Nível de Campanha', () => template({ N2: 'NOME' })],
    ['perícias em outra ordem', () => template({ B36: 'ARTE', B37: 'ACROBACIA' })],
    ['sem o título das aptidões', () => template({}, { B17: 'PODERES' })],
  ])('recusa uma planilha de outro formato: %s', async (_case, sheets) => {
    expect(await convert(sheets())).toEqual({
      ok: false,
      message: 'Esta planilha não é o modelo de ficha da mesa (abas PRINCIPAL e PODERES E APTIDÕES). Confira o arquivo ou preencha a ficha à mão.',
    });
  });

  it('valores que não são números inteiros viram uma mensagem com a célula, em português', async () => {
    expect(await convert(template({ N3: 'quatro', L14: '2,5', G49: 'x' }))).toEqual({
      ok: false,
      message:
        'A célula N3 (Nível de Campanha) deveria ter um número inteiro, e tem "quatro". ' +
        'A célula L14 (atributo Vigor) deveria ter um número inteiro, e tem "2,5". ' +
        'A célula G49 (pontos de Prestidigitação) deveria ter um número inteiro, e tem "x".',
    });
  });
});
