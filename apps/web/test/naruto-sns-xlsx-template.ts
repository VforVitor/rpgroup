import type { FixtureSheet } from './xlsx-fixture.ts';

/** O modelo de ficha da mesa, com valores inventados. As linhas com "*" são as perícias treinadas. */
export function template(main: Record<string, string | number> = {}, powers: Record<string, string | number> = {}): FixtureSheet[] {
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
