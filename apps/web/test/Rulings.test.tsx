// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RulingsPanel } from '../src/Rulings.tsx';

const API_URL = 'http://api.test';
const TOKEN = 'token-da-ana';
const CAMPAIGN_ID = 'c0000000-0000-4000-8000-00000000000a';
const BASE = `${API_URL}/campaigns/${CAMPAIGN_ID}/rulings`;
const SESSIONS = `${API_URL}/campaigns/${CAMPAIGN_ID}/sessions`;

const S2 = { id: 'f1000000-0000-4000-8000-000000000002', number: 2, playedOn: null };
const CANHAO = {
  id: 'e0000000-0000-4000-8000-000000000002',
  kind: 'effect',
  name: 'Canhão',
  source: 'Livro Básico, p. 95',
  sourcePath: 'Poderes > Raiton > Canhão',
  data: {},
  body: 'Texto.',
  techniques: [],
};
const LINKED = {
  id: 'd6000000-0000-4000-8000-000000000001',
  question: 'Canhão atravessa parede?',
  ruling: 'Sim, paredes finas.\nParedes grossas, não.',
  entry: { id: CANHAO.id, name: 'Canhão', source: 'Livro Básico, p. 95' },
  sessionNumber: 2,
  createdBy: 'Ana',
  createdAt: '2026-12-09T12:00:00+00:00',
};
const LOOSE = { ...LINKED, id: 'd6000000-0000-4000-8000-000000000002', question: 'Correr na água?', ruling: 'Só com chakra.', entry: null, sessionNumber: null, createdBy: null };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type Reply = { status?: number; body?: unknown };

/** API falsa. A lista de decisões muda a cada leitura, na ordem dada. */
function stubApi(lists: unknown[][] = [[LINKED, LOOSE]], create: Reply = { status: 201, body: { id: LINKED.id } }, remove: Reply = { status: 204 }) {
  const queue = [...lists];
  const respond = (reply: Reply) =>
    reply.body === undefined ? new Response(null, { status: reply.status ?? 204 }) : new Response(JSON.stringify(reply.body), { status: reply.status ?? 200 });
  const fetchFn = vi.fn<typeof fetch>((input, init) => {
    const url = input instanceof Request ? input.url : input.toString();
    const method = init?.method ?? 'GET';
    if (url === BASE && method === 'GET') return Promise.resolve(respond({ body: { rulings: queue.length > 1 ? queue.shift() : queue[0] } }));
    if (url === BASE && method === 'POST') return Promise.resolve(respond(create));
    if (url.startsWith(`${BASE}/`) && method === 'DELETE') return Promise.resolve(respond(remove));
    if (url === SESSIONS) return Promise.resolve(respond({ body: { sessions: [S2] } }));
    if (url.startsWith(`${API_URL}/rules/search`)) return Promise.resolve(respond({ body: { results: [CANHAO] } }));
    return Promise.reject(new Error(`rota inesperada: ${method} ${url}`));
  });
  vi.stubGlobal('fetch', fetchFn);
  return fetchFn;
}

const posted = (fetchFn: ReturnType<typeof stubApi>) =>
  fetchFn.mock.calls.filter(([u, init]) => u === BASE && init?.method === 'POST').map(([, init]) => JSON.parse(init?.body as string) as unknown);

function renderPanel(isGm: boolean) {
  render(<RulingsPanel apiUrl={API_URL} accessToken={TOKEN} campaignId={CAMPAIGN_ID} campaignName="Campanha A" isGm={isGm} />);
}

const items = async () => within(await screen.findByRole('list', { name: 'Decisões' })).getAllByRole('listitem');

describe('decisões do mestre', () => {
  it('o jogador lê as decisões com a regra, a sessão, quem cadastrou e a data, sem formulário nem Excluir', async () => {
    const fetchFn = stubApi();
    renderPanel(false);
    const [linked, loose] = await items();
    expect(linked?.textContent).toContain('Canhão atravessa parede?');
    expect(linked?.querySelectorAll('br')).toHaveLength(1);
    expect(linked?.textContent).toContain('Sobre Canhão (Livro Básico, p. 95) · sessão 2 · por Ana · 09/12/2026');
    expect(loose?.textContent).toContain('Sem regra do livro ligada · por o mestre · 09/12/2026');
    expect(screen.queryByRole('form', { name: 'Nova decisão' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Excluir' })).toBeNull();
    expect(fetchFn).toHaveBeenCalledWith(BASE, { headers: { Authorization: `Bearer ${TOKEN}` } });
    expect(fetchFn.mock.calls.some(([u]) => u === SESSIONS)).toBe(false);
  });

  it('sem decisões, diz que não há', async () => {
    stubApi([[]]);
    renderPanel(false);
    expect(await screen.findByText('Nenhuma decisão do mestre nesta campanha.')).toBeTruthy();
  });

  it('o mestre cadastra com a regra escolhida no livro e a sessão, sem espaços nas pontas, e a lista atualiza', async () => {
    const fetchFn = stubApi([[LOOSE], [LINKED, LOOSE]]);
    renderPanel(true);
    const form = await screen.findByRole('form', { name: 'Nova decisão' });
    fireEvent.change(within(form).getByLabelText('Pergunta'), { target: { value: '  Canhão atravessa parede? ' } });
    fireEvent.change(within(form).getByLabelText('Decisão'), { target: { value: ' Sim, paredes finas. ' } });
    fireEvent.change(within(form).getByLabelText('Buscar a regra no livro'), { target: { value: 'canhao' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Buscar regra' }));
    fireEvent.click(await within(form).findByRole('button', { name: 'Escolher' }));
    expect(within(form).getByText('Canhão (Livro Básico, p. 95)')).toBeTruthy();
    fireEvent.change(within(form).getByLabelText('Sessão em que foi tomada'), { target: { value: S2.id } });
    fireEvent.click(within(form).getByRole('button', { name: 'Cadastrar decisão' }));

    expect((await screen.findByRole('status')).textContent).toBe('Decisão cadastrada.');
    expect(posted(fetchFn)).toEqual([{ question: 'Canhão atravessa parede?', ruling: 'Sim, paredes finas.', entryId: CANHAO.id, sessionId: S2.id }]);
    expect(await items()).toHaveLength(2);
    expect(within(form).getByLabelText<HTMLInputElement>('Pergunta').value).toBe('');
    expect(within(form).getByLabelText<HTMLSelectElement>('Sessão em que foi tomada').value).toBe('');
    expect(within(form).queryByRole('button', { name: 'Tirar regra' })).toBeNull();
  });

  it('sem regra nem sessão, envia null; tirar a regra escolhida volta à busca', async () => {
    const fetchFn = stubApi();
    renderPanel(true);
    const form = await screen.findByRole('form', { name: 'Nova decisão' });
    fireEvent.change(within(form).getByLabelText('Buscar a regra no livro'), { target: { value: 'canhao' } });
    fireEvent.keyDown(within(form).getByLabelText('Buscar a regra no livro'), { key: 'Enter' });
    fireEvent.click(await within(form).findByRole('button', { name: 'Escolher' }));
    fireEvent.click(within(form).getByRole('button', { name: 'Tirar regra' }));
    expect(within(form).getByLabelText('Buscar a regra no livro')).toBeTruthy();
    fireEvent.change(within(form).getByLabelText('Pergunta'), { target: { value: 'Correr na água?' } });
    fireEvent.change(within(form).getByLabelText('Decisão'), { target: { value: 'Só com chakra.' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Cadastrar decisão' }));
    await screen.findByRole('status');
    expect(posted(fetchFn)).toEqual([{ question: 'Correr na água?', ruling: 'Só com chakra.', entryId: null, sessionId: null }]);
  });

  it('não envia sem pergunta ou sem decisão', async () => {
    const fetchFn = stubApi();
    renderPanel(true);
    const form = await screen.findByRole('form', { name: 'Nova decisão' });
    fireEvent.change(within(form).getByLabelText('Pergunta'), { target: { value: '  ' } });
    fireEvent.change(within(form).getByLabelText('Decisão'), { target: { value: 'Sim.' } });
    fireEvent.submit(form);
    fireEvent.change(within(form).getByLabelText('Pergunta'), { target: { value: 'Pergunta' } });
    fireEvent.change(within(form).getByLabelText('Decisão'), { target: { value: '   ' } });
    fireEvent.submit(form);
    expect(posted(fetchFn)).toEqual([]);
    expect(within(form).getByLabelText<HTMLInputElement>('Pergunta').maxLength).toBe(500);
    expect(within(form).getByLabelText<HTMLTextAreaElement>('Decisão').maxLength).toBe(4000);
  });

  it.each([
    [{ status: 403, body: { error: 'forbidden' } }, 'Só o mestre cadastra decisões.'],
    [{ status: 400, body: { error: 'invalid_reference' } }, 'A regra ou a sessão escolhida não é desta campanha.'],
    [{ status: 500, body: { error: 'internal_error' } }, 'Não foi possível cadastrar a decisão. Tente de novo.'],
  ])('explica a recusa %#, e mantém o que foi escrito', async (create, message) => {
    stubApi(undefined, create);
    renderPanel(true);
    const form = await screen.findByRole('form', { name: 'Nova decisão' });
    fireEvent.change(within(form).getByLabelText('Pergunta'), { target: { value: 'Pergunta' } });
    fireEvent.change(within(form).getByLabelText('Decisão'), { target: { value: 'Decisão' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Cadastrar decisão' }));
    expect((await screen.findByRole('alert')).textContent).toBe(message);
    expect(within(form).getByLabelText<HTMLInputElement>('Pergunta').value).toBe('Pergunta');
  });

  it('o mestre exclui só depois de confirmar, e a lista atualiza', async () => {
    const fetchFn = stubApi([[LINKED, LOOSE], [LOOSE]]);
    renderPanel(true);
    const [linked] = await items();
    fireEvent.click(within(linked as HTMLElement).getByRole('button', { name: 'Excluir' }));
    fireEvent.click(within(linked as HTMLElement).getByRole('button', { name: 'Cancelar' }));
    expect(fetchFn.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false);
    fireEvent.click(within(linked as HTMLElement).getByRole('button', { name: 'Excluir' }));
    fireEvent.click(within(linked as HTMLElement).getByRole('button', { name: 'Confirmar exclusão' }));
    await vi.waitFor(() => { expect(screen.queryByText('Canhão atravessa parede?')).toBeNull(); });
    expect(fetchFn).toHaveBeenCalledWith(`${BASE}/${LINKED.id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${TOKEN}` } });
  });

  it('avisa quando não consegue carregar ou apagar', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(() => Promise.resolve(new Response('{}', { status: 500 }))));
    renderPanel(false);
    expect((await screen.findByRole('alert')).textContent).toBe('Não foi possível carregar as decisões.');
    cleanup();
    stubApi(undefined, undefined, { status: 404, body: { error: 'not_found' } });
    renderPanel(true);
    const [linked] = await items();
    fireEvent.click(within(linked as HTMLElement).getByRole('button', { name: 'Excluir' }));
    fireEvent.click(within(linked as HTMLElement).getByRole('button', { name: 'Confirmar exclusão' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Não foi possível apagar a decisão.');
  });

  it('mostra tudo só como texto', async () => {
    const hostile = '<img src="https://evil.test/x.png">';
    stubApi([[{ ...LINKED, question: hostile, ruling: hostile, createdBy: hostile, entry: { ...LINKED.entry, name: hostile } }]]);
    renderPanel(false);
    await items();
    expect(document.querySelector('img')).toBeNull();
  });
});
