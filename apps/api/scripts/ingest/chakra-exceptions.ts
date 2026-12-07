import type { ChakraOverride } from '../../src/systems/naruto-sns/entries.ts';

/**
 * Custos de chakra do Livro Básico revisados à mão pelo mestre (ADR-29), por caminho no sumário.
 *
 * O rótulo "Custo de Chakra" do livro já é lido pela ingestão. Esta lista cobre o resto: entradas
 * cujo texto muda o custo sem o rótulo, ou cujo rótulo foi lido errado. O relatório chakra.json
 * da ingestão lista as entradas para revisar. Um valor aqui vale mais que o rótulo do livro, e um
 * caminho que não existe no livro impede a gravação.
 *
 * Exemplo: 'Poderes > ... > Nome do Efeito': { fixed: 2 },
 */
export const LIVRO_BASICO_CHAKRA_EXCEPTIONS: Readonly<Record<string, ChakraOverride>> = {};
