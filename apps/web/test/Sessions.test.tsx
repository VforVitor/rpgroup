// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionsPanel } from '../src/Sessions.tsx';

const API_URL = 'http://api.test';
const TOKEN = 'token-da-ana';
const CAMPAIGN_ID = 'c0000000-0000-4000-8000-00000000000a';
const BASE = `${API_URL}/campaigns/${CAMPAIGN_ID}/sessions`;

const S2 = { id: 'f1000000-0000-4000-8000-000000000002', number: 2, playedOn: '2026-11-21' };
const S1 = { id: 'f1000000-0000-4000-8000-000000000001', number: 1, playedOn: null };
const S3 = { id: 'f1000000-0000-4000-8000-000000000003', number: 3, playedOn: '2026-12-05' };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type Reply = { status?: number; body?: unknown };

/** API falsa. A lista de sessões muda a cada leitura, na ordem dada. */
function stubApi(lists: unknown[][], create: Reply = { status: 201, body: { id: S3.id } }, remove: Reply = { status: 204 }) {
  const queue = [...lists];
  const respond = (reply: Reply) =>
    reply.body === undefined ? new Response(null, { status: reply.status ?? 204 }) : new Response(JSON.stringify(reply.body), { status: reply.status ?? 200 });
  const fetchFn = vi.fn<typeof fetch>((input, init) => {
    const url = input instanceof Request ? input.url : input.toString();
    const method = init?.method ?? 'GET';
    if (url === BASE && method === 'GET') return Promise.resolve(respond({ body: { sessions: queue.length > 1 ? queue.shift() : queue[0] } }));
    if (url === BASE && method === 'POST') return Promise.resolve(respond(create));
    if (url.startsWith(`${BASE}/`) && method === 'DELETE') return Promise.resolve(respond(remove));
    return Promise.reject(new Error(`rota inesperada: ${method} ${url}`));
  });
  vi.stubGlobal('fetch', fetchFn);
  return fetchFn;
}

function renderPanel(isGm: boolean) {
  render(<SessionsPanel apiUrl={API_URL} accessToken={TOKEN} campaignId={CAMPAIGN_ID} campaignName="Campanha A" isGm={isGm} />);
}

describe('SessionsPanel', () => {
  it('lista as sessões com a data no formato brasileiro, buscando com o JWT do usuário', async () => {
    const fetchFn = stubApi([[S2, S1]]);
    renderPanel(false);
    const items = await screen.findAllByRole('listitem');
    // Cada sessão é um link para a página dela.
    expect(items.map((li) => [within(li).getByRole('link').textContent, within(li).getByRole('link').getAttribute('href')])).toEqual([
      ['Sessão 2 · 21/11/2026', `#/campanhas/${CAMPAIGN_ID}/sessoes/${S2.id}`],
      ['Sessão 1', `#/campanhas/${CAMPAIGN_ID}/sessoes/${S1.id}`],
    ]);
    expect(fetchFn).toHaveBeenCalledWith(BASE, { headers: { Authorization: `Bearer ${TOKEN}` } });
  });

  it('o jogador não vê o formulário nem o Excluir', async () => {
    stubApi([[S2, S1]]);
    renderPanel(false);
    await screen.findAllByRole('listitem');
    expect(screen.queryByRole('form', { name: 'Nova sessão' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Excluir' })).toBeNull();
  });

  it('o mestre cria a sessão seguinte, com a data, e a lista atualiza', async () => {
    const fetchFn = stubApi([[S2, S1], [S3, S2, S1]]);
    renderPanel(true);
    const form = await screen.findByRole('form', { name: 'Nova sessão' });
    expect(within(form).getByLabelText<HTMLInputElement>('Número').value).toBe('3');
    fireEvent.change(within(form).getByLabelText('Data em que foi jogada'), { target: { value: '2026-12-05' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Criar sessão' }));

    await screen.findByText('Sessão 3 · 05/12/2026');
    const post = fetchFn.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(post?.[1]).toEqual({
      method: 'POST',
      headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ number: 3, playedOn: '2026-12-05' }),
    });
    expect(within(form).getByLabelText<HTMLInputElement>('Número').value).toBe('4');
  });

  it('sem data, envia null; sem sessões, sugere a 1', async () => {
    const fetchFn = stubApi([[], [S1]]);
    renderPanel(true);
    expect(await screen.findByText('Nenhuma sessão registrada ainda.')).toBeTruthy();
    const form = screen.getByRole('form', { name: 'Nova sessão' });
    expect(within(form).getByLabelText<HTMLInputElement>('Número').value).toBe('1');
    fireEvent.click(within(form).getByRole('button', { name: 'Criar sessão' }));
    await screen.findByText('Sessão 1');
    const post = fetchFn.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(post?.[1]?.body).toBe(JSON.stringify({ number: 1, playedOn: null }));
  });

  it('número repetido mostra qual sessão já existe', async () => {
    stubApi([[S2, S1]], { status: 409, body: { error: 'number_taken' } });
    renderPanel(true);
    const form = await screen.findByRole('form', { name: 'Nova sessão' });
    fireEvent.change(within(form).getByLabelText('Número'), { target: { value: '2' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Criar sessão' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Já existe a sessão 2 nesta campanha.');
  });

  it('não envia número inválido', async () => {
    const fetchFn = stubApi([[S2, S1]]);
    renderPanel(true);
    const form = await screen.findByRole('form', { name: 'Nova sessão' });
    for (const value of ['', '0', '1.5']) {
      fireEvent.change(within(form).getByLabelText('Número'), { target: { value } });
      fireEvent.submit(form);
    }
    expect(fetchFn.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
  });

  it('o mestre exclui só depois de confirmar', async () => {
    const fetchFn = stubApi([[S2, S1], [S1]]);
    renderPanel(true);
    const [first] = await screen.findAllByRole('listitem');
    if (!first) throw new Error('sem sessões');
    fireEvent.click(within(first).getByRole('button', { name: 'Excluir' }));
    expect(fetchFn.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false);
    fireEvent.click(within(first).getByRole('button', { name: 'Confirmar exclusão' }));

    await vi.waitFor(() => { expect(screen.queryByText(/Sessão 2/)).toBeNull(); });
    expect(fetchFn).toHaveBeenCalledWith(`${BASE}/${S2.id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${TOKEN}` } });
  });

  it('mostra um erro genérico quando não consegue carregar', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(() => Promise.resolve(new Response('{}', { status: 500 }))));
    renderPanel(false);
    expect((await screen.findByRole('alert')).textContent).toBe('Não foi possível carregar as sessões.');
  });
});

describe('o que há em cada sessão', () => {
  const status = async () => (await screen.findAllByRole('listitem')).map((li) => li.querySelector('.session-status')?.textContent);

  it('o mestre vê as pendências, "em dia" quando a fila esvaziou, e as anotações', async () => {
    stubApi([[
      { ...S3, notes: 2, pending: 3, approved: 1 },
      { ...S2, notes: 1, pending: 0, approved: 4 },
      { ...S1, notes: 0, pending: 0, approved: 0 },
    ]]);
    renderPanel(true);
    expect(await status()).toEqual(['3 pendentes2 anotações', 'em dia1 anotação', '']);
  });

  it('o jogador vê os eventos que pode ler e quantas anotações enviou; pendências, nunca', async () => {
    stubApi([[
      // O RLS não manda pendências ao jogador; mesmo que viessem, a tela não as mostra.
      { ...S3, notes: 1, pending: 2, approved: 1 },
      { ...S2, notes: 0, pending: 0, approved: 2 },
      { ...S1, notes: 0, pending: 0, approved: 0 },
    ]]);
    renderPanel(false);
    expect(await status()).toEqual(['1 eventovocê enviou 1', '2 eventos', '']);
  });

  it('a API anterior, sem as contagens, mostra a sessão sem nada', async () => {
    stubApi([[S2]]);
    renderPanel(true);
    expect(await status()).toEqual(['']);
  });
});
