// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CampaignPage } from '../src/CampaignPage.tsx';
import type { CampaignTab } from '../src/router.ts';

const API_URL = 'http://api.test';
const TOKEN = 'token-da-ana';
const GM = { id: 'c0000000-0000-4000-8000-00000000000a', name: 'Campanha A', role: 'gm', ruleset: 'Naruto Shinobi no Sho' };
const PLAYER = { id: 'c0000000-0000-4000-8000-00000000000b', name: 'Campanha B', role: 'player', ruleset: 'Naruto Shinobi no Sho' };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** API falsa: a lista de campanhas e listas vazias para os painéis das abas. */
function stubApi(campaigns: Response = new Response(JSON.stringify({ campaigns: [GM, PLAYER] }))) {
  const fetchFn = vi.fn<typeof fetch>((input) => {
    const url = input instanceof Request ? input.url : input.toString();
    const path = url.replace(API_URL, '');
    if (path === '/campaigns') return Promise.resolve(campaigns.clone());
    if (path.endsWith('/sessions')) return Promise.resolve(new Response(JSON.stringify({ sessions: [] })));
    if (path.endsWith('/characters')) return Promise.resolve(new Response(JSON.stringify({ characters: [] })));
    if (path.endsWith('/rulings')) return Promise.resolve(new Response(JSON.stringify({ rulings: [] })));
    if (path.endsWith('/invites')) return Promise.resolve(new Response(JSON.stringify({ invites: [] })));
    return Promise.reject(new Error(`rota inesperada: ${path}`));
  });
  vi.stubGlobal('fetch', fetchFn);
  return fetchFn;
}

function renderPage(campaignId: string, tab: CampaignTab = 'sessoes') {
  return render(<CampaignPage apiUrl={API_URL} accessToken={TOKEN} campaignId={campaignId} tab={tab} />);
}

const tabs = async () => within(await screen.findByRole('navigation', { name: 'Seções da campanha' })).getAllByRole('link');

describe('página da campanha', () => {
  it('mostra o nome, o papel, o sistema e o caminho de volta para as campanhas', async () => {
    const fetchFn = stubApi();
    renderPage(GM.id);
    expect(await screen.findByRole('heading', { level: 1, name: 'Campanha A' })).toBeTruthy();
    expect(screen.getByText('Mestre')).toBeTruthy();
    expect(screen.getByText('Naruto Shinobi no Sho')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Voltar para Campanhas' }).getAttribute('href')).toBe('#/campanhas');
    expect(fetchFn).toHaveBeenCalledWith(`${API_URL}/campaigns`, { headers: { Authorization: `Bearer ${TOKEN}` } });
  });

  it('o mestre tem as quatro abas, cada uma com o próprio endereço, e a atual marcada', async () => {
    stubApi();
    renderPage(GM.id, 'decisoes');
    expect((await tabs()).map((a) => [a.textContent, a.getAttribute('href'), a.getAttribute('aria-current')])).toEqual([
      ['Sessões', `#/campanhas/${GM.id}`, null],
      ['Personagens', `#/campanhas/${GM.id}/personagens`, null],
      ['Decisões', `#/campanhas/${GM.id}/decisoes`, 'page'],
      ['Convites', `#/campanhas/${GM.id}/convites`, null],
    ]);
  });

  it('o jogador não tem a aba Convites', async () => {
    stubApi();
    renderPage(PLAYER.id);
    expect((await tabs()).map((a) => a.textContent)).toEqual(['Sessões', 'Personagens', 'Decisões']);
    expect(screen.getByText('Jogador')).toBeTruthy();
  });

  it.each([
    ['sessoes', 'Sessões de Campanha A'],
    ['personagens', 'Personagens de Campanha A'],
    ['decisoes', 'Decisões do mestre em Campanha A'],
    ['convites', 'Convites de Campanha A'],
  ] as const)('a aba %s mostra só o painel dela', async (tab, panel) => {
    stubApi();
    renderPage(GM.id, tab);
    expect(await screen.findByRole('group', { name: panel })).toBeTruthy();
    const others = ['Sessões de Campanha A', 'Personagens de Campanha A', 'Decisões do mestre em Campanha A', 'Convites de Campanha A'].filter((p) => p !== panel);
    for (const other of others) expect(screen.queryByRole('group', { name: other })).toBeNull();
  });

  it('trocar de aba não busca a campanha de novo', async () => {
    const fetchFn = stubApi();
    const { rerender } = renderPage(GM.id, 'sessoes');
    await screen.findByRole('group', { name: 'Sessões de Campanha A' });
    rerender(<CampaignPage apiUrl={API_URL} accessToken={TOKEN} campaignId={GM.id} tab="personagens" />);
    expect(await screen.findByRole('group', { name: 'Personagens de Campanha A' })).toBeTruthy();
    expect(fetchFn.mock.calls.filter(([url]) => url === `${API_URL}/campaigns`)).toHaveLength(1);
  });

  it('uma campanha de que o usuário não participa mostra "Campanha não encontrada"', async () => {
    stubApi();
    renderPage('c0000000-0000-4000-8000-0000000000ff');
    expect(await screen.findByRole('heading', { level: 1, name: 'Campanha não encontrada' })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Seções da campanha' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Voltar para Campanhas' })).toBeTruthy();
  });

  it('avisa quando não consegue carregar', async () => {
    stubApi(new Response('{}', { status: 500 }));
    renderPage(GM.id);
    expect((await screen.findByRole('alert')).textContent).toBe('Não foi possível carregar a campanha.');
    expect(screen.getByRole('link', { name: 'Voltar para Campanhas' })).toBeTruthy();
  });

  it('mostra o nome da campanha só como texto', async () => {
    const hostile = '<img src="https://evil.test/x.png">';
    stubApi(new Response(JSON.stringify({ campaigns: [{ ...GM, name: hostile }] })));
    renderPage(GM.id);
    expect(await screen.findByRole('heading', { level: 1, name: hostile })).toBeTruthy();
    expect(document.querySelector('img')).toBeNull();
  });
});
