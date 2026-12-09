// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { CAMPAIGN_TABS, parseRoute, paths, SESSION_TABS, useRoute } from '../src/router.ts';

const ID = 'c0000000-0000-4000-8000-00000000000a';
const SID = 'f1000000-0000-4000-8000-000000000002';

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
    [`#/campanhas/${ID}`, { page: 'campanha', campaignId: ID, tab: 'sessoes' }],
    [`#/campanhas/${ID}/`, { page: 'campanha', campaignId: ID, tab: 'sessoes' }],
    [`#/campanhas/${ID}/sessoes`, { page: 'campanha', campaignId: ID, tab: 'sessoes' }],
    [`#/campanhas/${ID}/personagens`, { page: 'campanha', campaignId: ID, tab: 'personagens' }],
    [`#/campanhas/${ID}/decisoes`, { page: 'campanha', campaignId: ID, tab: 'decisoes' }],
    [`#/campanhas/${ID}/convites`, { page: 'campanha', campaignId: ID, tab: 'convites' }],
    [`#/campanhas/${ID}/outra`, { page: 'not_found' }],
    [`#/campanhas/${ID}/sessoes/mais`, { page: 'not_found' }],
    [`#/campanhas/${ID}/sessoes/${SID}`, { page: 'sessao', campaignId: ID, sessionId: SID, tab: 'registro' }],
    [`#/campanhas/${ID}/sessoes/${SID}/registro`, { page: 'sessao', campaignId: ID, sessionId: SID, tab: 'registro' }],
    [`#/campanhas/${ID}/sessoes/${SID}/anotacoes`, { page: 'sessao', campaignId: ID, sessionId: SID, tab: 'anotacoes' }],
    [`#/campanhas/${ID}/sessoes/${SID}/outra`, { page: 'not_found' }],
    [`#/campanhas/${ID}/sessoes/${SID}/anotacoes/mais`, { page: 'not_found' }],
    [`#/campanhas/${ID}/personagens/${SID}`, { page: 'not_found' }],
    ['#/campanhas/nao-e-id', { page: 'not_found' }],
    [`#/campanhas/${ID.toUpperCase()}`, { page: 'not_found' }],
    [`#/livro/${ID}`, { page: 'not_found' }],
  ])('%s', (hash, route) => {
    expect(parseRoute(hash)).toEqual(route);
  });

  it('os links levam às telas certas', () => {
    expect(parseRoute(paths.campanhas)).toEqual({ page: 'campanhas' });
    expect(parseRoute(paths.livro)).toEqual({ page: 'livro' });
    expect(paths.campanha(ID)).toBe(`#/campanhas/${ID}`);
    for (const tab of CAMPAIGN_TABS) expect(parseRoute(paths.campanha(ID, tab))).toEqual({ page: 'campanha', campaignId: ID, tab });
    expect(paths.sessao(ID, SID)).toBe(`#/campanhas/${ID}/sessoes/${SID}`);
    for (const tab of SESSION_TABS) expect(parseRoute(paths.sessao(ID, SID, tab))).toEqual({ page: 'sessao', campaignId: ID, sessionId: SID, tab });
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
