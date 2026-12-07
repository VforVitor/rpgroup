import { describe, expect, it } from 'vitest';
import { buildEntries } from '../scripts/ingest/build.ts';
import { planUpsert } from '../scripts/ingest/upsert.ts';
import type { OutlineNode } from '../scripts/ingest/types.ts';
import { LAYOUT, LEFT, RIGHT, item, page } from './ingest-helpers.ts';

const OPTIONS = { ...LAYOUT, book: 'Livro Teste' };

function node(title: string, pageNumber: number, x: number, y: number, children: OutlineNode[] = []): OutlineNode {
  return { title, page: pageNumber, x, y, children };
}

// Um livro de mentira com um poder, um grupo de efeitos e um efeito que passa de coluna.
const pages = [
  page(5, [
    item(LEFT, 500, 'RAITON', true),
    item(LEFT, 485, 'Poder de raios de teste.'),
    item(LEFT, 400, 'EFEITOS DE NÍVEL 2', true),
    item(LEFT, 300, 'LÂMINA', true),
    item(LEFT, 285, 'Ação:', true),
    item(LEFT + 40, 285, 'Movimento'),
    item(LEFT, 255, 'Concentra chakra na mão.'),
    item(RIGHT, 500, 'Continua na outra coluna.'),
  ]),
  page(6, [item(LEFT, 500, 'REGRA FINAL', true), item(LEFT, 485, 'Texto final.')]),
];
const POW = ['Poderes', 'Descrições dos Poderes Comuns'];
const outline = [
  node('Poderes', 5, LEFT, 520, [
    node('Descrições dos Poderes Comuns', 5, LEFT, 520, [
      node('Raiton', 5, LEFT, 501, [node('Efeitos de Nível 2', 5, LEFT, 401, [node('Lâmina', 5, LEFT, 301)])]),
    ]),
  ]),
  node('Regra Final', 6, LEFT, 501),
];

describe('buildEntries', () => {
  const report = buildEntries(pages, outline, OPTIONS);
  const byName = (name: string) => report.entries.find((e) => e.name === name);

  it('gera uma entrada por marcador, com caminho, pai, tipo e página', () => {
    expect(report.invalid).toEqual([]);
    expect(report.entries.map((e) => [e.sourcePath, e.parentPath, e.depth, e.kind])).toEqual([
      ['Poderes', null, 0, 'rule'],
      ['Poderes > Descrições dos Poderes Comuns', 'Poderes', 1, 'rule'],
      [[...POW, 'Raiton'].join(' > '), POW.join(' > '), 2, 'power'],
      [[...POW, 'Raiton', 'Efeitos de Nível 2'].join(' > '), [...POW, 'Raiton'].join(' > '), 3, 'rule'],
      [[...POW, 'Raiton', 'Efeitos de Nível 2', 'Lâmina'].join(' > '), [...POW, 'Raiton', 'Efeitos de Nível 2'].join(' > '), 4, 'effect'],
      ['Regra Final', null, 0, 'rule'],
    ]);
    expect(byName('Lâmina')?.source).toBe('Livro Teste, p. 5');
  });

  it('o texto vai até a próxima entrada, passando de coluna, sem a linha do título', () => {
    expect(byName('Raiton')?.body).toBe('Poder de raios de teste.');
    expect(byName('Lâmina')?.body).toBe('Ação: Movimento\nConcentra chakra na mão.\nContinua na outra coluna.');
    expect(byName('Regra Final')?.body).toBe('Texto final.');
  });

  it('guarda os campos validados pelo schema do tipo', () => {
    expect(byName('Lâmina')?.data).toEqual({ level: 2, action: 'Movimento' });
  });

  it('marca as entradas que falam de chakra para revisão (ADR-29)', () => {
    expect(report.chakraMentions).toEqual([{ sourcePath: [...POW, 'Raiton', 'Efeitos de Nível 2', 'Lâmina'].join(' > '), page: 5 }]);
  });

  it('manda para o relatório o que o schema recusa, e os filhos que ficariam sem pai', () => {
    const bad = [node('Poderes', 5, LEFT, 520, [node('Descrições dos Poderes Comuns', 5, LEFT, 520, [node('Raiton', 5, LEFT, 501, [
      node('Efeitos de Nível 2', 5, LEFT, 401, [node('Lâmina', 5, LEFT, 301)]),
    ])])])];
    // Um nível 0 é recusado pelo schema.
    const zero = JSON.parse(JSON.stringify(bad).replace('Efeitos de Nível 2', 'Efeitos de Nível 0')) as OutlineNode[];
    const result = buildEntries(pages, zero, OPTIONS);
    expect(result.invalid.map((i) => [i.sourcePath.split(' > ').at(-1), i.problems])).toEqual([
      ['Lâmina', [expect.stringMatching(/^level: /)]],
    ]);

    const duplicated = buildEntries(pages, [...outline, node('Regra Final', 6, LEFT, 480)], OPTIONS);
    expect(duplicated.invalid).toEqual([{ sourcePath: 'Regra Final', page: 6, problems: ['caminho repetido no sumário'] }]);
  });

  it('descarta em cascata os filhos de uma entrada recusada', () => {
    const outlineWithChild = [node('Poderes', 5, LEFT, 520, [node('Descrições dos Poderes Comuns', 5, LEFT, 520, [node('Raiton', 5, LEFT, 501, [
      node('Efeitos de Nível 0', 5, LEFT, 401, [
        node('Lâmina', 5, LEFT, 301, [node('Detalhe', 5, RIGHT, 501, [node('Subdetalhe', 5, RIGHT, 400)])]),
      ]),
    ])])])];
    const result = buildEntries(pages, outlineWithChild, OPTIONS);
    expect(result.invalid.map((i) => [i.sourcePath.split(' > ').at(-1), i.problems])).toEqual([
      ['Lâmina', [expect.stringMatching(/^level: /)]],
      ['Detalhe', ['o pai não entrou']],
      ['Subdetalhe', ['o pai não entrou']],
    ]);
    expect(result.entries.map((e) => e.name)).not.toContain('Detalhe');
    expect(result.entries.map((e) => e.name)).not.toContain('Subdetalhe');
  });
});

describe('planUpsert', () => {
  it('grava os pais antes dos filhos', () => {
    const { entries } = buildEntries(pages, outline, OPTIONS);
    const plan = planUpsert([...entries].reverse());
    expect(plan.map((group) => group.map((e) => e.depth))).toEqual([[0, 0], [1], [2], [3], [4]]);
  });
});

describe('custo de chakra (ADR-29)', () => {
  const LAMINA = [...POW, 'Raiton', 'Efeitos de Nível 2', 'Lâmina'].join(' > ');

  // O mesmo livro de mentira, com o rótulo "Custo de Chakra" na Lâmina e uma regra que fala de chakra.
  function bookWithCost(cost: string | null) {
    const label = cost === null ? [] : [item(LEFT, 270, 'Custo de Chakra:', true), item(LEFT + 90, 270, cost)];
    return [
      page(5, [
        item(LEFT, 500, 'RAITON', true),
        item(LEFT, 485, 'Poder de raios de teste.'),
        item(LEFT, 400, 'EFEITOS DE NÍVEL 2', true),
        item(LEFT, 300, 'LÂMINA', true),
        item(LEFT, 285, 'Ação:', true),
        item(LEFT + 40, 285, 'Movimento'),
        ...label,
        item(LEFT, 240, 'Concentra chakra na mão.'),
      ]),
      page(6, [item(LEFT, 500, 'REGRA FINAL', true), item(LEFT, 485, 'O chakra recupera com descanso.')]),
    ];
  }
  const lamina = (report: ReturnType<typeof buildEntries>) => report.entries.find((e) => e.sourcePath === LAMINA);

  it('o rótulo vira o custo próprio, e a entrada sai da lista de revisão', () => {
    const report = buildEntries(bookWithCost('3'), outline, OPTIONS);
    expect(lamina(report)?.data).toEqual({ level: 2, action: 'Movimento', chakraCost: { fixed: 3 } });
    expect(report.chakraMentions).toEqual([]);
    expect(report.unknownLabels).toEqual([]);
  });

  it('fórmulas e custos que dependem do texto também vêm do rótulo', () => {
    expect(lamina(buildEntries(bookWithCost('2 +1 por nível do poder'), outline, OPTIONS))?.data.chakraCost).toEqual({ perLevel: 1, plus: 2 });
    expect(lamina(buildEntries(bookWithCost('ver texto'), outline, OPTIONS))?.data.chakraCost).toEqual({ seeText: true });
  });

  it('"padrão do poder" não cria exceção, e a entrada também não precisa de revisão', () => {
    const report = buildEntries(bookWithCost('padrão do poder'), outline, OPTIONS);
    expect(lamina(report)?.data).toEqual({ level: 2, action: 'Movimento' });
    expect(report.chakraMentions).toEqual([]);
  });

  it('sem rótulo, a técnica que fala de chakra vai para a revisão; a regra geral não', () => {
    const report = buildEntries(bookWithCost(null), outline, OPTIONS);
    expect(report.chakraMentions).toEqual([{ sourcePath: LAMINA, page: 5 }]);
  });

  it('a lista revisada vale mais que o rótulo e tira a entrada da revisão', () => {
    const withLabel = buildEntries(bookWithCost('ver texto'), outline, { ...OPTIONS, chakraExceptions: { [LAMINA]: { fixed: 2 } } });
    expect(lamina(withLabel)?.data.chakraCost).toEqual({ fixed: 2 });

    const withoutLabel = buildEntries(bookWithCost(null), outline, { ...OPTIONS, chakraExceptions: { [LAMINA]: { fixed: 0 } } });
    expect(lamina(withoutLabel)?.data.chakraCost).toEqual({ fixed: 0 });
    expect(withoutLabel.chakraMentions).toEqual([]);
    expect(withoutLabel.unusedChakraExceptions).toEqual([]);
  });

  it('aponta os caminhos da lista revisada que não existem no livro', () => {
    const report = buildEntries(bookWithCost(null), outline, { ...OPTIONS, chakraExceptions: { 'Poderes > Não Existe': { fixed: 1 } } });
    expect(report.unusedChakraExceptions).toEqual(['Poderes > Não Existe']);
  });

  it('uma exceção revisada que o schema do tipo não aceita vai para as inválidas', () => {
    const report = buildEntries(bookWithCost(null), outline, { ...OPTIONS, chakraExceptions: { 'Regra Final': { fixed: 1 } } });
    expect(report.invalid.map((i) => i.sourcePath)).toEqual(['Regra Final']);
  });
});
