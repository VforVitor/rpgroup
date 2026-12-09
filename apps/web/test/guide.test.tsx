// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import guideText from '../../../docs/guia-da-mesa.md?raw';
import { GuideBlocks, parseGuide, renderInline, slugify, type Block } from '../src/guide.tsx';
import { HelpPage } from '../src/Help.tsx';

afterEach(() => {
  cleanup();
});

const scrollIntoView = vi.fn();

beforeAll(() => {
  // O jsdom não rola a página; a Ajuda chama scrollIntoView ao abrir numa seção.
  Element.prototype.scrollIntoView = scrollIntoView;
});

const headings = (blocks: Block[]): string[] =>
  blocks.flatMap((b) => {
    if (b.type === 'heading') return [b.id];
    if (b.type === 'list') return b.items.flatMap((item) => headings(item.blocks));
    return [];
  });

describe('slugify', () => {
  it.each([
    ['Revisar e aprovar (fila de aprovação)', 'revisar-e-aprovar-fila-de-aprovacao'],
    ['Decisões de regra', 'decisoes-de-regra'],
    ['  Personagens e NPCs  ', 'personagens-e-npcs'],
    ['Dúvidas e problemas', 'duvidas-e-problemas'],
  ])('%s → %s', (text, slug) => {
    expect(slugify(text)).toBe(slug);
  });
});

describe('parseGuide', () => {
  it('lê títulos, parágrafos de várias linhas e citação', () => {
    expect(parseGuide('# Título\n\nUma linha\ncontinua aqui.\n\n> Aviso\n> em duas linhas\n\n## Seção dois')).toEqual([
      { type: 'heading', level: 1, text: 'Título', id: 'titulo' },
      { type: 'paragraph', text: 'Uma linha continua aqui.' },
      { type: 'quote', text: 'Aviso em duas linhas' },
      { type: 'heading', level: 2, text: 'Seção dois', id: 'secao-dois' },
    ]);
  });

  it('lê listas numeradas com itens dentro de itens', () => {
    const [list] = parseGuide('1. Primeiro\n2. Segundo\n   - dentro\n   - outro\n3. Terceiro');
    expect(list).toEqual({
      type: 'list',
      ordered: true,
      items: [
        { text: 'Primeiro', blocks: [] },
        { text: 'Segundo', blocks: [{ type: 'list', ordered: false, items: [{ text: 'dentro', blocks: [] }, { text: 'outro', blocks: [] }] }] },
        { text: 'Terceiro', blocks: [] },
      ],
    });
  });

  it('um parágrafo recuado depois de uma linha em branco continua no item; sem recuo, sai da lista', () => {
    const blocks = parseGuide('- Item\n  - dentro\n\n  Continua no item.\n- Outro\n\nFora da lista.');
    expect(blocks).toEqual([
      {
        type: 'list',
        ordered: false,
        items: [
          { text: 'Item', blocks: [{ type: 'list', ordered: false, items: [{ text: 'dentro', blocks: [] }] }, { type: 'paragraph', text: 'Continua no item.' }] },
          { text: 'Outro', blocks: [] },
        ],
      },
      { type: 'paragraph', text: 'Fora da lista.' },
    ]);
  });

  it('uma linha em branco entre itens não quebra a lista; uma lista de outro tipo começa outra', () => {
    const blocks = parseGuide('- a\n\n- b\n1. c');
    expect(blocks.map((b) => (b.type === 'list' ? [b.ordered, b.items.map((i) => i.text)] : b.type))).toEqual([
      [false, ['a', 'b']],
      [true, ['c']],
    ]);
  });

  it('o texto do item pode continuar na linha de baixo, recuado', () => {
    expect(parseGuide('- começa aqui\n  e termina aqui')).toEqual([
      { type: 'list', ordered: false, items: [{ text: 'começa aqui e termina aqui', blocks: [] }] },
    ]);
  });

  it('um título ou uma citação logo depois de um parágrafo, sem linha em branco, começam outro bloco', () => {
    expect(parseGuide('Texto\n## Título\nMais\n> Nota').map((b) => b.type)).toEqual(['paragraph', 'heading', 'paragraph', 'quote']);
  });

  it('dentro de um item, uma linha sem recuo encerra o parágrafo e sai do item', () => {
    expect(parseGuide('- Item\n\n  Dentro\nFora')).toEqual([
      { type: 'list', ordered: false, items: [{ text: 'Item', blocks: [{ type: 'paragraph', text: 'Dentro' }] }] },
      { type: 'paragraph', text: 'Fora' },
    ]);
  });

  it('aceita quebras de linha do Windows', () => {
    expect(parseGuide('## A\r\n\r\nTexto')).toEqual([
      { type: 'heading', level: 2, text: 'A', id: 'a' },
      { type: 'paragraph', text: 'Texto' },
    ]);
  });
});

describe('renderInline', () => {
  it('negrito, código e endereço https viram elementos; o resto continua texto', () => {
    render(<p data-testid="p">{renderInline('Use **Aprovar**, o `código` e https://rpgroup-web.vercel.app.')}</p>);
    const p = screen.getByTestId('p');
    expect(p.querySelector('strong')?.textContent).toBe('Aprovar');
    expect(p.querySelector('code')?.textContent).toBe('código');
    const link = p.querySelector('a');
    expect(link?.getAttribute('href')).toBe('https://rpgroup-web.vercel.app');
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(p.textContent).toBe('Use Aprovar, o código e https://rpgroup-web.vercel.app.');
  });

  it('asteriscos e crases soltos continuam texto', () => {
    render(<p data-testid="p">{renderInline('** e ` sozinhos')}{renderInline('**')}{renderInline('`')}</p>);
    expect(screen.getByTestId('p').querySelector('strong, code')).toBeNull();
    expect(screen.getByTestId('p').textContent).toBe('** e ` sozinhos**`');
  });

  it('marcação de HTML no texto continua texto', () => {
    const { container } = render(<GuideBlocks blocks={parseGuide('<img src=x onerror=alert(1)> e http://inseguro.test')} />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('a')).toBeNull();
    expect(container.textContent).toBe('<img src=x onerror=alert(1)> e http://inseguro.test');
  });
});

describe('o guia de verdade', () => {
  const blocks = parseGuide(guideText);

  it('tem as seções para todos, para os jogadores e para o mestre', () => {
    const sections = blocks.filter((b) => b.type === 'heading' && b.level === 2).map((b) => (b.type === 'heading' ? b.text : ''));
    expect(sections).toEqual(['Para todos', 'Para os jogadores', 'Para o mestre', 'Dúvidas e problemas']);
  });

  it('não tem dois títulos com o mesmo id', () => {
    const ids = headings(blocks);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('toda dica do app leva a uma seção que existe no guia', () => {
    const dir = join(import.meta.dirname, '..', 'src');
    const sources = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx'));
    const used = sources.flatMap((f) => [...readFileSync(join(dir, f), 'utf8').matchAll(/help="([^"]+)"/g)].map((m) => m[1]));
    expect(used.length).toBeGreaterThanOrEqual(10);
    const ids = new Set(headings(blocks));
    expect(used.filter((slug) => slug === undefined || !ids.has(slug))).toEqual([]);
  });
});

describe('HelpPage', () => {
  it('mostra o índice com as seções e os tópicos, cada um com o próprio endereço', () => {
    render(<HelpPage section={null} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Ajuda' })).toBeTruthy();
    const index = screen.getByRole('navigation', { name: 'Seções do guia' });
    expect(within(index).getByRole('link', { name: 'Para o mestre' }).getAttribute('href')).toBe('#/ajuda/para-o-mestre');
    expect(within(index).getByRole('link', { name: 'Decisões de regra' }).getAttribute('href')).toBe('#/ajuda/decisoes-de-regra');
    // O título do guia vira o título da página: não aparece duas vezes.
    expect(screen.queryByRole('heading', { name: 'Guia da mesa' })).toBeNull();
  });

  it('aberta numa seção, leva o foco ao título dela e rola até ele', () => {
    render(<HelpPage section="decisoes-de-regra" />);
    const heading = screen.getByRole('heading', { level: 3, name: 'Decisões de regra' });
    expect(document.activeElement).toBe(heading);
    expect(scrollIntoView.mock.contexts).toContain(heading);
  });

  it('uma seção que não existe só abre a página', () => {
    render(<HelpPage section="nao-existe" />);
    expect(screen.getByRole('heading', { level: 1, name: 'Ajuda' })).toBeTruthy();
    expect(document.activeElement).toBe(document.body);
  });
});
