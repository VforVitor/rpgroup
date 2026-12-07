import type { BuildOptions } from './build.ts';
import { LIVRO_BASICO_CHAKRA_EXCEPTIONS } from './chakra-exceptions.ts';

export const RULESET = 'Naruto Shinobi no Sho';

/**
 * Leiaute do Livro Básico 4.1b: paisagem com duas colunas. Nos marcadores, a coluna da direita
 * começa em x = 436; o cabeçalho e o número da página ficam nos 30 pontos do topo e do rodapé.
 */
export const LIVRO_BASICO: BuildOptions = {
  book: 'Livro Básico',
  splitX: 421,
  margin: 30,
  chakraExceptions: LIVRO_BASICO_CHAKRA_EXCEPTIONS,
};
