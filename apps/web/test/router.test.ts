// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { parseRoute, paths, useRoute } from '../src/router.ts';

afterEach(() => {
  window.location.hash = '';
});

describe('parseRoute', () => {
  it.each([
    ['', { page: 'campanhas' }],
    ['#', { page: 'campanhas' }],
    ['#/', { page: 'campanhas' }],
    ['#/campanhas', { page: 'campanhas' }],
    ['#/campanhas/', { page: 'campanhas' }],
    ['#/livro', { page: 'livro' }],
    ['#/outra', { page: 'not_found' }],
    ['#/livros', { page: 'not_found' }],
  ])('%s', (hash, route) => {
    expect(parseRoute(hash)).toEqual(route);
  });

  it('os links levam às telas certas', () => {
    expect(parseRoute(paths.campanhas)).toEqual({ page: 'campanhas' });
    expect(parseRoute(paths.livro)).toEqual({ page: 'livro' });
  });
});

describe('useRoute', () => {
  it('acompanha o endereço, inclusive o voltar do navegador', () => {
    window.location.hash = '#/livro';
    const { result, unmount } = renderHook(() => useRoute());
    expect(result.current).toEqual({ page: 'livro' });
    act(() => {
      window.location.hash = '#/campanhas';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(result.current).toEqual({ page: 'campanhas' });
    unmount();
  });
});
