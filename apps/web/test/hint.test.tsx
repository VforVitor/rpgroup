// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmptyState, Hint } from '../src/Hint.tsx';
import { Avatar, Icon, initials, toneOf } from '../src/icons.tsx';
import { parseRoute, paths } from '../src/router.ts';

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Hint', () => {
  it('mostra a dica com o link para a seção do guia', () => {
    render(<Hint id="teste" help="decisoes-de-regra">Uma dica.</Hint>);
    const hint = screen.getByRole('complementary', { name: 'Dica' });
    expect(hint.textContent).toBe('Uma dica. Ver no guia');
    expect(screen.getByRole('link', { name: 'Ver no guia' }).getAttribute('href')).toBe('#/ajuda/decisoes-de-regra');
  });

  it('sem seção do guia, não tem link', () => {
    render(<Hint id="teste">Uma dica.</Hint>);
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('fechada, some e não volta neste aparelho; as outras dicas continuam', () => {
    const { unmount } = render(<Hint id="teste">Uma dica.</Hint>);
    fireEvent.click(screen.getByRole('button', { name: 'Fechar a dica' }));
    expect(screen.queryByRole('complementary', { name: 'Dica' })).toBeNull();
    expect(window.localStorage.getItem('rpgroup.dica.teste')).toBe('1');
    unmount();
    render(
      <>
        <Hint id="teste">Uma dica.</Hint>
        <Hint id="outra">Outra dica.</Hint>
      </>,
    );
    expect(screen.getAllByRole('complementary', { name: 'Dica' }).map((h) => h.textContent)).toEqual(['Outra dica.']);
  });

  it('sem acesso ao armazenamento, a dica aparece e ainda fecha', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('bloqueado');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('bloqueado');
    });
    render(<Hint id="teste">Uma dica.</Hint>);
    fireEvent.click(screen.getByRole('button', { name: 'Fechar a dica' }));
    expect(screen.queryByRole('complementary', { name: 'Dica' })).toBeNull();
  });
});

describe('EmptyState', () => {
  it('mostra o título e o texto do próximo passo', () => {
    const { container } = render(<EmptyState icon="sessions" title="Crie a primeira sessão">Nenhuma sessão.</EmptyState>);
    expect(container.querySelector('.empty-title')?.textContent).toBe('Crie a primeira sessão');
    expect(screen.getByText('Nenhuma sessão.').className).toBe('empty');
  });
});

describe('ícones e selos', () => {
  it('o ícone é decorativo: escondido do leitor de tela', () => {
    const { container } = render(<Icon name="book" />);
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('focusable')).toBe('false');
    expect(svg?.querySelector('path')?.getAttribute('d')).toMatch(/^M/);
  });

  it.each([
    ['Campanha A', 'CA'],
    ['  hikaru   kazami  ', 'HK'],
    ['Kenji', 'KE'],
    ['Ângela de Souza', 'ÂD'],
    ['K', 'K'],
    ['', ''],
  ])('as iniciais de "%s" são "%s"', (name, expected) => {
    expect(initials(name)).toBe(expected);
  });

  it('a cor do selo é fixa por nome, entre seis', () => {
    expect(toneOf('Campanha A')).toBe(toneOf('Campanha A'));
    const tones = new Set(['Campanha A', 'Campanha B', 'Kenji', 'Ryuu Sombrio', 'Hana', 'Vilão', 'Hikaru', 'Konoha'].map(toneOf));
    expect(tones.size).toBeGreaterThan(1);
    for (const tone of tones) expect(tone >= 0 && tone < 6).toBe(true);
  });

  it('as iniciais do selo ficam fora do texto da página', () => {
    const { container } = render(<Avatar name="Campanha A" />);
    const avatar = container.querySelector('.avatar');
    expect(avatar?.textContent).toBe('');
    expect(avatar?.getAttribute('data-initials')).toBe('CA');
    expect(avatar?.getAttribute('aria-hidden')).toBe('true');
    expect(avatar?.className).toBe(`avatar tone-${String(toneOf('Campanha A'))}`);
  });
});

describe('rota da Ajuda', () => {
  it.each([
    ['#/ajuda', { page: 'ajuda', section: null }],
    ['#/ajuda/', { page: 'ajuda', section: null }],
    ['#/ajuda/decisoes-de-regra', { page: 'ajuda', section: 'decisoes-de-regra' }],
    ['#/ajuda/Decisoes', { page: 'not_found' }],
    ['#/ajuda/a/b', { page: 'not_found' }],
    [`#/ajuda/${'a'.repeat(81)}`, { page: 'not_found' }],
  ])('%s', (hash, route) => {
    expect(parseRoute(hash)).toEqual(route);
  });

  it('os endereços da Ajuda', () => {
    expect(paths.ajuda()).toBe('#/ajuda');
    expect(paths.ajuda('sessoes')).toBe('#/ajuda/sessoes');
  });
});
