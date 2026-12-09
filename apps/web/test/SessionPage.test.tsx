// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SessionTab } from '../src/router.ts';
import { SessionPage } from '../src/SessionPage.tsx';

const API_URL = 'http://api.test';
const TOKEN = 'token-da-ana';
const GM = { id: 'c0000000-0000-4000-8000-00000000000a', name: 'Campanha A', role: 'gm', ruleset: 'Naruto Shinobi no Sho' };
const PLAYER = { id: 'c0000000-0000-4000-8000-00000000000b', name: 'Campanha B', role: 'player', ruleset: 'Naruto Shinobi no Sho' };
const S2 = { id: 'f1000000-0000-4000-8000-000000000002', number: 2, playedOn: '2026-11-21' };
const S1 = { id: 'f1000000-0000-4000-8000-000000000001', number: 1, playedOn: null };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** API falsa: campanhas, sessões e listas vazias para o registro e as anotações. */
function stubApi(campaigns: Response = new Response(JSON.stringify({ campaigns: [GM, PLAYER] }))) {
  const fetchFn = vi.fn<typeof fetch>((input) => {
    const url = input instanceof Request ? input.url : input.toString();
    const path = url.replace(API_URL, '');
    if (path === '/campaigns') return Promise.resolve(campaigns.clone());
    if (path.endsWith('/sessions')) return Promise.resolve(new Response(JSON.stringify({ sessions: [S2, S1] })));
    if (path.endsWith('/record')) return Promise.resolve(new Response(JSON.stringify({ summary: null, events: [] })));
    if (path.endsWith('/characters')) return Promise.resolve(new Response(JSON.stringify({ characters: [] })));
    if (path.endsWith('/notes')) return Promise.resolve(new Response(JSON.stringify({ notes: [] })));
    return Promise.reject(new Error(`rota inesperada: ${path}`));
  });
  vi.stubGlobal('fetch', fetchFn);
  return fetchFn;
}

function renderPage(campaignId: string, sessionId: string, tab: SessionTab = 'registro') {
  return render(<SessionPage apiUrl={API_URL} accessToken={TOKEN} campaignId={campaignId} sessionId={sessionId} tab={tab} />);
}

describe('página da sessão', () => {
  it('mostra o número, a campanha, a data e o caminho de volta para as sessões da campanha', async () => {
    const fetchFn = stubApi();
    renderPage(GM.id, S2.id);
    expect(await screen.findByRole('heading', { level: 1, name: 'Sessão 2' })).toBeTruthy();
    expect(screen.getByText('Campanha A · jogada em 21/11/2026')).toBeTruthy();
    expect(screen.getByRole('link', { name: '← Campanha A' }).getAttribute('href')).toBe(`#/campanhas/${GM.id}`);
    expect(fetchFn).toHaveBeenCalledWith(`${API_URL}/campaigns/${GM.id}/sessions`, { headers: { Authorization: `Bearer ${TOKEN}` } });
  });

  it('sem data, mostra só a campanha', async () => {
    stubApi();
    renderPage(GM.id, S1.id);
    expect(await screen.findByRole('heading', { level: 1, name: 'Sessão 1' })).toBeTruthy();
    expect(screen.getByText('Campanha A')).toBeTruthy();
  });

  it('as abas Registro e Anotações têm o próprio endereço, com a atual marcada', async () => {
    stubApi();
    renderPage(GM.id, S2.id, 'anotacoes');
    const links = within(await screen.findByRole('navigation', { name: 'Seções da sessão' })).getAllByRole('link');
    expect(links.map((a) => [a.textContent, a.getAttribute('href'), a.getAttribute('aria-current')])).toEqual([
      ['Registro', `#/campanhas/${GM.id}/sessoes/${S2.id}`, null],
      ['Anotações', `#/campanhas/${GM.id}/sessoes/${S2.id}/anotacoes`, 'page'],
    ]);
  });

  it('a aba Registro mostra a fila para o mestre', async () => {
    stubApi();
    renderPage(GM.id, S2.id, 'registro');
    const record = await screen.findByRole('group', { name: 'Registro da sessão 2' });
    expect(await within(record).findByText(/Nada daqui aparece para os jogadores/)).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Anotações da sessão 2' })).toBeNull();
  });

  it('a aba Registro mostra ao jogador só o que foi aprovado', async () => {
    stubApi();
    renderPage(PLAYER.id, S2.id, 'registro');
    const record = await screen.findByRole('group', { name: 'Registro da sessão 2' });
    expect(await within(record).findByText('Nada registrado ainda nesta sessão.')).toBeTruthy();
    expect(within(record).queryByText(/Nada daqui aparece para os jogadores/)).toBeNull();
  });

  it('a aba Anotações mostra as anotações, com o texto do papel de quem vê', async () => {
    stubApi();
    renderPage(PLAYER.id, S2.id, 'anotacoes');
    const notes = await screen.findByRole('group', { name: 'Anotações da sessão 2' });
    expect(within(notes).getByText('Sua anotação fica visível só para você e para o mestre.')).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Registro da sessão 2' })).toBeNull();
  });

  it('uma sessão que não é da campanha mostra "Sessão não encontrada"', async () => {
    stubApi();
    renderPage(GM.id, 'f1000000-0000-4000-8000-0000000000ff');
    expect(await screen.findByRole('heading', { level: 1, name: 'Sessão não encontrada' })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Seções da sessão' })).toBeNull();
  });

  it('uma campanha de que o usuário não participa também mostra "Sessão não encontrada"', async () => {
    stubApi(new Response(JSON.stringify({ campaigns: [PLAYER] })));
    renderPage(GM.id, S2.id);
    expect(await screen.findByRole('heading', { level: 1, name: 'Sessão não encontrada' })).toBeTruthy();
    expect(screen.getByRole('link', { name: '← Sessões' }).getAttribute('href')).toBe(`#/campanhas/${GM.id}`);
  });

  it('avisa quando não consegue carregar', async () => {
    stubApi(new Response('{}', { status: 500 }));
    renderPage(GM.id, S2.id);
    expect((await screen.findByRole('alert')).textContent).toBe('Não foi possível carregar a sessão.');
  });
});
