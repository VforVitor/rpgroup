// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionsPanel } from '../src/Sessions.tsx';

const API_URL = 'http://api.test';
const TOKEN = 'token-da-carla';
const CAMPAIGN_ID = 'c0000000-0000-4000-8000-00000000000a';
const SESSIONS = `${API_URL}/campaigns/${CAMPAIGN_ID}/sessions`;

const S2 = { id: 'f1000000-0000-4000-8000-000000000002', number: 2, playedOn: '2026-11-21' };
const S1 = { id: 'f1000000-0000-4000-8000-000000000001', number: 1, playedOn: null };
const NOTES_S2 = `${SESSIONS}/${S2.id}/notes`;

const MINE = {
  id: 'd4000000-0000-4000-8000-000000000001',
  content: 'Kenji enfrentou o Ryuu na ponte.\nAprendeu a Kaminari Dama.',
  createdAt: '2026-12-08T12:00:00+00:00',
  author: 'Carla',
  mine: true,
};
const BRUNO = { ...MINE, id: 'd4000000-0000-4000-8000-000000000002', content: 'O grupo chegou à vila.', author: 'Bruno', mine: false };
const EXTRACTED = {
  summary: 'created',
  events: [
    { id: 'd5000000-0000-4000-8000-000000000001', description: 'Luta na ponte', participants: ['Kenji', 'Ryuu Sombrio'], suggestedNames: ['Itachi'] },
    { id: 'd5000000-0000-4000-8000-000000000002', description: 'Chegada à vila', participants: [], suggestedNames: [] },
  ],
};
const EXTRACT_URL = `${API_URL}/campaigns/${CAMPAIGN_ID}/notes/${BRUNO.id}/extract`;
const HIDDEN_AUTHOR = { ...BRUNO, id: 'd4000000-0000-4000-8000-000000000003', author: null };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type Reply = { status?: number; body?: unknown };
type Routes = { lists?: unknown[][]; create?: Reply; remove?: Reply; listReply?: Reply; extract?: Reply | Promise<Response> };

/** API falsa. A lista de anotações muda a cada leitura, na ordem dada. */
function stubApi(routes: Routes = {}) {
  const lists = [...(routes.lists ?? [[MINE]])];
  const respond = (reply: Reply) =>
    reply.body === undefined ? new Response(null, { status: reply.status ?? 204 }) : new Response(JSON.stringify(reply.body), { status: reply.status ?? 200 });
  const fetchFn = vi.fn<typeof fetch>((input, init) => {
    const url = input instanceof Request ? input.url : input.toString();
    const method = init?.method ?? 'GET';
    if (url === SESSIONS && method === 'GET') return Promise.resolve(respond({ body: { sessions: [S2, S1] } }));
    if (url.endsWith('/notes') && method === 'GET') {
      if (routes.listReply) return Promise.resolve(respond(routes.listReply));
      return Promise.resolve(respond({ body: { notes: lists.length > 1 ? lists.shift() : lists[0] } }));
    }
    if (url === NOTES_S2 && method === 'POST') return Promise.resolve(respond(routes.create ?? { status: 201, body: { id: 'd4000000-0000-4000-8000-000000000009' } }));
    if (url.endsWith('/extract') && method === 'POST') {
      if (routes.extract instanceof Promise) return routes.extract;
      return Promise.resolve(respond(routes.extract ?? { status: 201, body: EXTRACTED }));
    }
    if (url.startsWith(`${API_URL}/campaigns/${CAMPAIGN_ID}/notes/`) && method === 'DELETE') return Promise.resolve(respond(routes.remove ?? { status: 204 }));
    return Promise.reject(new Error(`rota inesperada: ${method} ${url}`));
  });
  vi.stubGlobal('fetch', fetchFn);
  return fetchFn;
}

const posts = (fetchFn: ReturnType<typeof stubApi>) =>
  fetchFn.mock.calls.filter(([, init]) => init?.method === 'POST').map(([u, init]) => [u, JSON.parse(init?.body as string) as unknown]);

async function openNotes(isGm = false, session = 'Sessão 2') {
  render(<SessionsPanel apiUrl={API_URL} accessToken={TOKEN} campaignId={CAMPAIGN_ID} campaignName="Campanha A" isGm={isGm} />);
  const items = await screen.findAllByRole('listitem');
  const item = items.find((li) => li.textContent.startsWith(session));
  if (!item) throw new Error(`sem ${session}`);
  fireEvent.click(within(item).getByRole('button', { name: 'Anotações' }));
  const number = session.replace('Sessão ', '');
  return screen.findByRole('group', { name: `Anotações da sessão ${number}` });
}

const noteItems = async (view: HTMLElement) =>
  within(await within(view).findByRole('list', { name: /Anotações enviadas/ })).getAllByRole('listitem');

describe('anotações da sessão', () => {
  it('o jogador vê as que enviou, com as quebras de linha, e sabe quem mais vê', async () => {
    const fetchFn = stubApi();
    const view = await openNotes();
    const [mine] = await noteItems(view);
    expect(mine?.textContent).toContain('Você · 08/12/2026');
    expect(mine?.querySelectorAll('br')).toHaveLength(1);
    expect(mine?.textContent).toContain('Kenji enfrentou o Ryuu na ponte.Aprendeu a Kaminari Dama.');
    expect(within(view).getByText('Sua anotação fica visível só para você e para o mestre.')).toBeTruthy();
    expect(fetchFn).toHaveBeenCalledWith(NOTES_S2, { headers: { Authorization: `Bearer ${TOKEN}` } });
  });

  it('o mestre vê as de todos, com o autor, e pode excluir qualquer uma', async () => {
    stubApi({ lists: [[MINE, BRUNO, HIDDEN_AUTHOR].map((n) => ({ ...n, mine: false }))] });
    const view = await openNotes(true);
    const items = await noteItems(view);
    expect(items.map((li) => li.textContent.split(' · ')[0])).toEqual(['Carla', 'Bruno', 'Alguém']);
    expect(items.every((li) => within(li).queryByRole('button', { name: 'Excluir' }) !== null)).toBe(true);
    expect(within(view).getByText('Você vê as anotações de todos os membros.')).toBeTruthy();
  });

  it('o jogador só exclui a própria', async () => {
    stubApi({ lists: [[MINE, BRUNO]] });
    const view = await openNotes();
    const [mine, other] = await noteItems(view);
    expect(within(mine as HTMLElement).queryByRole('button', { name: 'Excluir' })).not.toBeNull();
    expect(within(other as HTMLElement).queryByRole('button', { name: 'Excluir' })).toBeNull();
  });

  it('sem anotações, diz que não há, com o texto de cada papel', async () => {
    stubApi({ lists: [[]] });
    expect(within(await openNotes()).getByText('Você ainda não enviou anotações desta sessão.')).toBeTruthy();
    cleanup();
    stubApi({ lists: [[]] });
    expect(within(await openNotes(true)).getByText('Nenhuma anotação desta sessão ainda.')).toBeTruthy();
  });

  it('envia o texto sem os espaços das pontas, limpa o campo e recarrega', async () => {
    const fetchFn = stubApi({ lists: [[], [MINE]] });
    const view = await openNotes();
    fireEvent.change(within(view).getByLabelText('Sua anotação'), { target: { value: '  Kenji aprendeu.\n ' } });
    fireEvent.click(within(view).getByRole('button', { name: 'Enviar anotação' }));
    expect((await within(view).findByRole('status')).textContent).toBe('Anotação enviada.');
    expect(posts(fetchFn)).toEqual([[NOTES_S2, { content: 'Kenji aprendeu.' }]]);
    expect(within(view).getByLabelText<HTMLTextAreaElement>('Sua anotação').value).toBe('');
    expect(await noteItems(view)).toHaveLength(1);
  });

  it('não envia texto em branco; o campo tem o limite de 20 mil caracteres', async () => {
    const fetchFn = stubApi();
    const view = await openNotes();
    const field = within(view).getByLabelText<HTMLTextAreaElement>('Sua anotação');
    expect(field.maxLength).toBe(20000);
    fireEvent.change(field, { target: { value: '   ' } });
    fireEvent.submit(within(view).getByRole('form', { name: 'Nova anotação da sessão 2' }));
    expect(posts(fetchFn)).toEqual([]);
  });

  it.each([
    [{ status: 403, body: { error: 'forbidden' } }, 'Você não pode enviar anotações nesta campanha.'],
    [{ status: 404, body: { error: 'not_found' } }, 'Esta sessão não existe mais.'],
    [{ status: 500, body: { error: 'internal_error' } }, 'Não foi possível enviar a anotação. Tente de novo.'],
  ])('explica a recusa %#, e mantém o texto', async (create, message) => {
    stubApi({ create });
    const view = await openNotes();
    fireEvent.change(within(view).getByLabelText('Sua anotação'), { target: { value: 'Texto' } });
    fireEvent.click(within(view).getByRole('button', { name: 'Enviar anotação' }));
    expect((await within(view).findByRole('alert')).textContent).toBe(message);
    expect(within(view).getByLabelText<HTMLTextAreaElement>('Sua anotação').value).toBe('Texto');
    expect(within(view).queryByRole('status')).toBeNull();
  });

  it('exclui só depois de confirmar, e recarrega', async () => {
    const fetchFn = stubApi({ lists: [[MINE], []] });
    const view = await openNotes();
    const [mine] = await noteItems(view);
    fireEvent.click(within(mine as HTMLElement).getByRole('button', { name: 'Excluir' }));
    expect(fetchFn.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false);
    fireEvent.click(within(mine as HTMLElement).getByRole('button', { name: 'Confirmar exclusão' }));
    expect(await within(view).findByText('Você ainda não enviou anotações desta sessão.')).toBeTruthy();
    expect(fetchFn).toHaveBeenCalledWith(`${API_URL}/campaigns/${CAMPAIGN_ID}/notes/${MINE.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${TOKEN}` },
    });
  });

  it('Cancelar não exclui; uma falha ao excluir avisa', async () => {
    const fetchFn = stubApi({ remove: { status: 500, body: {} } });
    const view = await openNotes();
    const [mine] = await noteItems(view);
    fireEvent.click(within(mine as HTMLElement).getByRole('button', { name: 'Excluir' }));
    fireEvent.click(within(mine as HTMLElement).getByRole('button', { name: 'Cancelar' }));
    expect(within(mine as HTMLElement).queryByRole('button', { name: 'Confirmar exclusão' })).toBeNull();
    expect(fetchFn.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false);
    fireEvent.click(within(mine as HTMLElement).getByRole('button', { name: 'Excluir' }));
    fireEvent.click(within(mine as HTMLElement).getByRole('button', { name: 'Confirmar exclusão' }));
    expect((await within(view).findByRole('alert')).textContent).toBe('Não foi possível excluir a anotação.');
  });

  it('o botão abre e fecha, e cada sessão busca as suas', async () => {
    const fetchFn = stubApi({ lists: [[]] });
    const view = await openNotes(false, 'Sessão 1');
    expect(view).toBeTruthy();
    expect(fetchFn).toHaveBeenCalledWith(`${SESSIONS}/${S1.id}/notes`, { headers: { Authorization: `Bearer ${TOKEN}` } });
    const button = screen.getAllByRole('button', { name: 'Anotações' })[1] as HTMLElement;
    expect(button.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(button);
    expect(screen.queryByRole('group', { name: 'Anotações da sessão 1' })).toBeNull();
  });

  it('avisa quando não consegue carregar', async () => {
    stubApi({ listReply: { status: 500, body: {} } });
    const view = await openNotes();
    expect((await within(view).findByRole('alert')).textContent).toBe('Não foi possível carregar as anotações.');
  });

  it('mostra o texto e o autor só como texto', async () => {
    const hostile = '<img src="https://evil.test/x.png">';
    stubApi({ lists: [[{ ...BRUNO, content: hostile, author: hostile }]] });
    const view = await openNotes(true);
    await noteItems(view);
    expect(document.querySelector('img')).toBeNull();
    expect(view.textContent).toContain(hostile);
  });
});

describe('extração de uma anotação', () => {
  const gmNotes = [[{ ...BRUNO }, { ...MINE, mine: false }]];
  const extractButton = (item: HTMLElement) => within(item).getByRole('button', { name: 'Extrair eventos' });

  it('o jogador não vê o botão', async () => {
    stubApi();
    const view = await openNotes();
    await noteItems(view);
    expect(within(view).queryByRole('button', { name: 'Extrair eventos' })).toBeNull();
  });

  it('o mestre extrai: mostra os eventos propostos, os participantes, as sugestões e o resumo', async () => {
    const fetchFn = stubApi({ lists: gmNotes });
    const view = await openNotes(true);
    const [bruno] = await noteItems(view);
    fireEvent.click(extractButton(bruno as HTMLElement));
    const status = await within(bruno as HTMLElement).findByRole('status');
    expect(status.textContent).toContain('2 eventos propostos, ocultos dos jogadores até a sua aprovação. Resumo da sessão proposto. Extrair de novo cria outras propostas.');
    expect(within(status).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Luta na ponte · Participantes: Kenji, Ryuu Sombrio · Sugestões de NPC: Itachi',
      'Chegada à vila',
    ]);
    expect(fetchFn).toHaveBeenCalledWith(EXTRACT_URL, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}` } });
  });

  it('enquanto extrai, avisa e não deixa pedir outra extração', async () => {
    let finish: (res: Response) => void = () => undefined;
    const pending = new Promise<Response>((resolve) => { finish = resolve; });
    stubApi({ lists: gmNotes, extract: pending });
    const view = await openNotes(true);
    const [bruno, mine] = await noteItems(view);
    fireEvent.click(extractButton(bruno as HTMLElement));
    expect(bruno?.textContent).toContain('Extraindo… pode levar até um minuto.');
    expect(extractButton(bruno as HTMLElement)).toHaveProperty('disabled', true);
    expect(extractButton(mine as HTMLElement)).toHaveProperty('disabled', true);
    finish(new Response(JSON.stringify(EXTRACTED), { status: 201 }));
    await within(bruno as HTMLElement).findByRole('status');
    expect(extractButton(mine as HTMLElement)).toHaveProperty('disabled', false);
    expect(bruno?.textContent).not.toContain('Extraindo');
  });

  it.each([
    ['replaced', 'O resumo proposto da sessão foi substituído pelo novo.'],
    ['kept_approved', 'O resumo da sessão já estava aprovado e não mudou.'],
  ])('resumo %s', async (summary, message) => {
    stubApi({ lists: gmNotes, extract: { status: 201, body: { ...EXTRACTED, summary, events: [EXTRACTED.events[1]] } } });
    const view = await openNotes(true);
    const [bruno] = await noteItems(view);
    fireEvent.click(extractButton(bruno as HTMLElement));
    const status = await within(bruno as HTMLElement).findByRole('status');
    expect(status.textContent).toContain(`1 evento proposto, ocultos dos jogadores até a sua aprovação. ${message}`);
  });

  it('sem eventos nem resumo, diz que não há eventos', async () => {
    stubApi({ lists: gmNotes, extract: { status: 201, body: { summary: 'none', events: [] } } });
    const view = await openNotes(true);
    const [bruno] = await noteItems(view);
    fireEvent.click(extractButton(bruno as HTMLElement));
    const status = await within(bruno as HTMLElement).findByRole('status');
    expect(status.textContent).toBe('0 eventos propostos, ocultos dos jogadores até a sua aprovação. Extrair de novo cria outras propostas.');
    expect(within(status).queryByRole('list')).toBeNull();
  });

  it.each([
    [503, 'not_configured', 'A extração não está configurada neste ambiente.'],
    [429, 'provider_limit', 'O limite diário do provedor acabou. Tente de novo depois da meia-noite UTC (21h em Brasília).'],
    [503, 'provider_unavailable', 'O provedor não respondeu. A anotação continua aqui; tente de novo.'],
    [502, 'provider_failed', 'O provedor recusou o pedido. Tente de novo.'],
    [502, 'invalid_output', 'A resposta do modelo veio fora do formato, e nada foi gravado. Tente de novo.'],
    [403, 'forbidden', 'Só o mestre extrai eventos.'],
    [404, 'not_found', 'Esta anotação não existe mais.'],
    [500, 'internal_error', 'Não foi possível extrair agora. Tente de novo.'],
  ])('erro %i %s explica ao mestre e deixa tentar de novo', async (status, error, message) => {
    stubApi({ lists: gmNotes, extract: { status, body: { error } } });
    const view = await openNotes(true);
    const [bruno] = await noteItems(view);
    fireEvent.click(extractButton(bruno as HTMLElement));
    expect((await within(bruno as HTMLElement).findByRole('alert')).textContent).toBe(message);
    expect(extractButton(bruno as HTMLElement)).toHaveProperty('disabled', false);
  });

  it('mostra o que a extração devolveu só como texto', async () => {
    const hostile = '<img src="https://evil.test/x.png">';
    stubApi({ lists: gmNotes, extract: { status: 201, body: { summary: 'created', events: [{ ...EXTRACTED.events[0], description: hostile, participants: [hostile], suggestedNames: [hostile] }] } } });
    const view = await openNotes(true);
    const [bruno] = await noteItems(view);
    fireEvent.click(extractButton(bruno as HTMLElement));
    await within(bruno as HTMLElement).findByRole('status');
    expect(document.querySelector('img')).toBeNull();
  });
});
