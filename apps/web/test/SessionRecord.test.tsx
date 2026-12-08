// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionsPanel } from '../src/Sessions.tsx';

const API_URL = 'http://api.test';
const TOKEN = 'token-da-ana';
const CAMPAIGN_ID = 'c0000000-0000-4000-8000-00000000000a';
const CAMPAIGN = `${API_URL}/campaigns/${CAMPAIGN_ID}`;
const S2 = { id: 'f1000000-0000-4000-8000-000000000002', number: 2, playedOn: '2026-11-21' };
const RECORD_URL = `${CAMPAIGN}/sessions/${S2.id}/record`;
const SUMMARY_URL = `${CAMPAIGN}/sessions/${S2.id}/summary`;

const KENJI = { id: 'd0000000-0000-4000-8000-000000000001', name: 'Kenji' };
const RYUU = { id: 'd0000000-0000-4000-8000-000000000002', name: 'Ryuu Sombrio' };
const HANA = { id: 'd0000000-0000-4000-8000-000000000003', name: 'Hana' };
const CHARACTERS = [KENJI, RYUU, HANA].map((c) => ({ ...c, kind: 'npc', visibility: 'public', ownedByMe: false, techniques: [] }));

const PROPOSED = {
  id: 'd5000000-0000-4000-8000-000000000001',
  description: 'Luta na ponte',
  status: 'proposed',
  visibility: 'gm_only',
  participants: [KENJI, RYUU],
  suggestedNames: ['Itachi'],
  sourceAuthor: 'Carla',
};
const APPROVED = {
  id: 'd5000000-0000-4000-8000-000000000002',
  description: 'Chegada à vila',
  status: 'approved',
  visibility: 'public',
  participants: [],
  suggestedNames: [],
  sourceAuthor: null,
};
const GM_RECORD = { summary: { content: 'Resumo proposto.', status: 'proposed' }, events: [PROPOSED, APPROVED] };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type Reply = { status?: number; body?: unknown };

/** API falsa. O registro muda a cada leitura, na ordem dada; as mudanças respondem com change. */
function stubApi(records: unknown[], change: Reply = { status: 204 }, recordReply?: Reply) {
  const queue = [...records];
  const respond = (reply: Reply) =>
    reply.body === undefined ? new Response(null, { status: reply.status ?? 204 }) : new Response(JSON.stringify(reply.body), { status: reply.status ?? 200 });
  const fetchFn = vi.fn<typeof fetch>((input, init) => {
    const url = input instanceof Request ? input.url : input.toString();
    const method = init?.method ?? 'GET';
    if (method === 'GET' && url === `${CAMPAIGN}/sessions`) return Promise.resolve(respond({ body: { sessions: [S2] } }));
    if (method === 'GET' && url === RECORD_URL) {
      if (recordReply) return Promise.resolve(respond(recordReply));
      return Promise.resolve(respond({ body: queue.length > 1 ? queue.shift() : queue[0] }));
    }
    if (method === 'GET' && url === `${CAMPAIGN}/characters`) return Promise.resolve(respond({ body: { characters: CHARACTERS } }));
    if (method !== 'GET' && url.startsWith(CAMPAIGN)) return Promise.resolve(respond(change));
    return Promise.reject(new Error(`rota inesperada: ${method} ${url}`));
  });
  vi.stubGlobal('fetch', fetchFn);
  return fetchFn;
}

/** As mudanças enviadas: método, caminho depois da campanha e corpo. */
const changes = (fetchFn: ReturnType<typeof stubApi>) =>
  fetchFn.mock.calls
    .filter(([, init]) => (init?.method ?? 'GET') !== 'GET')
    .map(([url, init]) => [init?.method, (url instanceof Request ? url.url : url.toString()).replace(CAMPAIGN, ''), init?.body === undefined ? undefined : (JSON.parse(init.body as string) as unknown)]);

async function openRecord(isGm: boolean) {
  render(<SessionsPanel apiUrl={API_URL} accessToken={TOKEN} campaignId={CAMPAIGN_ID} campaignName="Campanha A" isGm={isGm} />);
  const [session] = await screen.findAllByRole('listitem');
  fireEvent.click(within(session as HTMLElement).getByRole('button', { name: 'Registro' }));
  return screen.findByRole('group', { name: 'Registro da sessão 2' });
}

const proposal = async (view: HTMLElement) => {
  const [item] = within(await within(view).findByRole('list', { name: 'Propostas' })).getAllByRole('listitem').filter((li) => li.parentElement?.getAttribute('aria-label') === 'Propostas');
  if (!item) throw new Error('sem proposta');
  return item;
};

describe('registro da sessão para o jogador', () => {
  it('mostra o resumo aprovado e os eventos com os participantes, sem nenhum controle de revisão', async () => {
    const fetchFn = stubApi([{ summary: { content: 'O grupo chegou à vila.\nA névoa cobria tudo.', status: 'approved' }, events: [{ ...APPROVED, participants: [KENJI] }] }]);
    const view = await openRecord(false);
    expect(within(view).getByRole('region', { name: 'Resumo' }).textContent).toBe('ResumoO grupo chegou à vila.A névoa cobria tudo.');
    expect(within(view).getByRole('region', { name: 'Resumo' }).querySelectorAll('br')).toHaveLength(1);
    expect(within(within(view).getByRole('list', { name: 'Eventos' })).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Chegada à vila · Kenji']);
    expect(within(view).queryAllByRole('button')).toEqual([]);
    expect(fetchFn).toHaveBeenCalledWith(RECORD_URL, { headers: { Authorization: `Bearer ${TOKEN}` } });
    expect(fetchFn.mock.calls.some(([url]) => url === `${CAMPAIGN}/characters`)).toBe(false);
  });

  it('sem nada aprovado, diz que não há registro', async () => {
    stubApi([{ summary: null, events: [] }]);
    expect(within(await openRecord(false)).getByText('Nada registrado ainda nesta sessão.')).toBeTruthy();
  });

  it('avisa quando não consegue carregar', async () => {
    stubApi([], undefined, { status: 500, body: {} });
    expect((await within(await openRecord(false)).findByRole('alert')).textContent).toBe('Não foi possível carregar o registro da sessão.');
  });
});

describe('fila de aprovação do mestre', () => {
  it('separa propostas e aprovados, com status, visibilidade, autora, participantes e sugestões', async () => {
    stubApi([GM_RECORD]);
    const view = await openRecord(true);
    const item = await proposal(view);
    expect(item.textContent).toContain('Proposto · oculto dos jogadores · da anotação de Carla');
    expect(within(within(item).getByRole('list', { name: 'Participantes' })).getAllByRole('listitem').map((li) => li.firstChild?.textContent)).toEqual(['Kenji', 'Ryuu Sombrio']);
    expect(within(item).getByRole('list', { name: 'Sugestões de NPC' }).textContent).toContain('Itachi');
    const approved = within(within(view).getByRole('list', { name: 'Aprovados' })).getAllByRole('listitem');
    expect(approved[0]?.textContent).toContain('Aprovado · visível para os jogadores');
    expect(approved[0]?.textContent).not.toContain('da anotação');
    expect(within(view).getByRole('region', { name: 'Resumo' }).textContent).toContain('Resumo · Proposto');
  });

  it('aprova, publica e volta para proposta, recarregando o registro', async () => {
    const fetchFn = stubApi([GM_RECORD, { ...GM_RECORD, events: [{ ...PROPOSED, status: 'approved' }, APPROVED] }]);
    const view = await openRecord(true);
    const item = await proposal(view);
    fireEvent.click(within(item).getByLabelText('Visível para os jogadores'));
    fireEvent.click(within(item).getByRole('button', { name: 'Aprovar' }));
    await within(view).findByRole('list', { name: 'Aprovados' });
    await vi.waitFor(() => { expect(within(view).queryByRole('list', { name: 'Propostas' })).toBeNull(); });
    const [first] = within(within(view).getByRole('list', { name: 'Aprovados' })).getAllByRole('listitem');
    fireEvent.click(within(first as HTMLElement).getByRole('button', { name: 'Voltar para proposta' }));
    fireEvent.click(within(first as HTMLElement).getByLabelText('Visível para os jogadores'));
    await vi.waitFor(() => { expect(changes(fetchFn)).toHaveLength(4); });
    expect(changes(fetchFn)).toEqual([
      ['PATCH', `/events/${PROPOSED.id}`, { visibility: 'public' }],
      ['PATCH', `/events/${PROPOSED.id}`, { status: 'approved' }],
      ['PATCH', `/events/${PROPOSED.id}`, { status: 'proposed' }],
      ['PATCH', `/events/${PROPOSED.id}`, { visibility: 'public' }],
    ]);
    expect(fetchFn.mock.calls.filter(([url]) => url === RECORD_URL).length).toBeGreaterThan(1);
  });

  it('oculta um evento aprovado e público', async () => {
    const fetchFn = stubApi([GM_RECORD]);
    const view = await openRecord(true);
    const [approved] = within(await within(view).findByRole('list', { name: 'Aprovados' })).getAllByRole('listitem');
    const box = within(approved as HTMLElement).getByLabelText<HTMLInputElement>('Visível para os jogadores');
    expect(box.checked).toBe(true);
    fireEvent.click(box);
    await vi.waitFor(() => { expect(changes(fetchFn)).toEqual([['PATCH', `/events/${APPROVED.id}`, { visibility: 'gm_only' }]]); });
  });

  it('edita o texto do evento sem espaços nas pontas; Cancelar não envia; texto em branco não salva', async () => {
    const fetchFn = stubApi([GM_RECORD]);
    const view = await openRecord(true);
    const item = await proposal(view);
    fireEvent.click(within(item).getByRole('button', { name: 'Editar texto' }));
    fireEvent.change(within(item).getByLabelText('Texto do evento'), { target: { value: '   ' } });
    expect(within(item).getByRole('button', { name: 'Salvar texto' })).toHaveProperty('disabled', true);
    fireEvent.click(within(item).getByRole('button', { name: 'Cancelar' }));
    expect(within(item).queryByLabelText('Texto do evento')).toBeNull();
    fireEvent.click(within(item).getByRole('button', { name: 'Editar texto' }));
    expect(within(item).getByLabelText<HTMLTextAreaElement>('Texto do evento').value).toBe('Luta na ponte');
    fireEvent.change(within(item).getByLabelText('Texto do evento'), { target: { value: '  Luta na ponte, revisada ' } });
    fireEvent.click(within(item).getByRole('button', { name: 'Salvar texto' }));
    await vi.waitFor(() => { expect(changes(fetchFn)).toEqual([['PATCH', `/events/${PROPOSED.id}`, { description: 'Luta na ponte, revisada' }]]); });
  });

  it('descarta (apaga) só depois de confirmar', async () => {
    const fetchFn = stubApi([GM_RECORD]);
    const view = await openRecord(true);
    const item = await proposal(view);
    fireEvent.click(within(item).getByRole('button', { name: 'Descartar' }));
    fireEvent.click(within(item).getByRole('button', { name: 'Cancelar' }));
    expect(changes(fetchFn)).toEqual([]);
    fireEvent.click(within(item).getByRole('button', { name: 'Descartar' }));
    fireEvent.click(within(item).getByRole('button', { name: 'Confirmar descarte' }));
    await vi.waitFor(() => { expect(changes(fetchFn)).toEqual([['DELETE', `/events/${PROPOSED.id}`, undefined]]); });
  });

  it('tira um participante e liga outro, escolhendo só entre quem ainda não participa', async () => {
    const fetchFn = stubApi([GM_RECORD]);
    const view = await openRecord(true);
    const item = await proposal(view);
    fireEvent.click(within(item).getByRole('button', { name: 'Tirar Ryuu Sombrio' }));
    const select = within(item).getByLabelText<HTMLSelectElement>('Ligar personagem');
    expect([...select.options].map((o) => o.textContent)).toEqual(['Escolha', 'Hana']);
    expect(within(item).getByRole('button', { name: 'Ligar' })).toHaveProperty('disabled', true);
    fireEvent.change(select, { target: { value: HANA.id } });
    fireEvent.click(within(item).getByRole('button', { name: 'Ligar' }));
    await vi.waitFor(() => { expect(changes(fetchFn)).toHaveLength(2); });
    expect(changes(fetchFn)).toEqual([
      ['DELETE', `/events/${PROPOSED.id}/participants/${RYUU.id}`, undefined],
      ['POST', `/events/${PROPOSED.id}/participants`, { characterId: HANA.id }],
    ]);
  });

  it('resolve a sugestão criando um NPC ou ligando a um personagem, e descarta', async () => {
    const fetchFn = stubApi([GM_RECORD]);
    const view = await openRecord(true);
    const item = await proposal(view);
    fireEvent.click(within(item).getByRole('button', { name: 'Criar NPC Itachi' }));
    expect(within(item).getByRole('button', { name: 'Ligar Itachi' })).toHaveProperty('disabled', true);
    fireEvent.change(within(item).getByLabelText('Ligar Itachi a'), { target: { value: RYUU.id } });
    fireEvent.click(within(item).getByRole('button', { name: 'Ligar Itachi' }));
    fireEvent.click(within(item).getByRole('button', { name: 'Descartar Itachi' }));
    await vi.waitFor(() => { expect(changes(fetchFn)).toHaveLength(3); });
    expect(changes(fetchFn)).toEqual([
      ['POST', `/events/${PROPOSED.id}/suggestions/resolve`, { name: 'Itachi', characterId: null }],
      ['POST', `/events/${PROPOSED.id}/suggestions/resolve`, { name: 'Itachi', characterId: RYUU.id }],
      ['POST', `/events/${PROPOSED.id}/suggestions/discard`, { name: 'Itachi' }],
    ]);
  });

  it('o resumo: aprova, edita sem espaços nas pontas, volta para proposta e descarta só depois de confirmar', async () => {
    const fetchFn = stubApi([GM_RECORD, { ...GM_RECORD, summary: { content: 'Resumo proposto.', status: 'approved' } }]);
    const view = await openRecord(true);
    const summary = within(view).getByRole('region', { name: 'Resumo' });
    fireEvent.click(within(summary).getByRole('button', { name: 'Aprovar resumo' }));
    const back = await within(view).findByRole('button', { name: 'Voltar resumo para proposta' });
    fireEvent.click(back);
    const region = within(view).getByRole('region', { name: 'Resumo' });
    fireEvent.click(within(region).getByRole('button', { name: 'Editar resumo' }));
    fireEvent.change(within(region).getByLabelText('Texto do resumo'), { target: { value: ' Resumo novo. ' } });
    fireEvent.click(within(region).getByRole('button', { name: 'Salvar resumo' }));
    fireEvent.click(within(region).getByRole('button', { name: 'Descartar resumo' }));
    fireEvent.click(within(region).getByRole('button', { name: 'Confirmar descarte do resumo' }));
    await vi.waitFor(() => { expect(changes(fetchFn)).toHaveLength(4); });
    expect(changes(fetchFn)).toEqual([
      ['PATCH', `/sessions/${S2.id}/summary`, { status: 'approved' }],
      ['PATCH', `/sessions/${S2.id}/summary`, { status: 'proposed' }],
      ['PATCH', `/sessions/${S2.id}/summary`, { content: 'Resumo novo.' }],
      ['DELETE', `/sessions/${S2.id}/summary`, undefined],
    ]);
    expect(fetchFn).toHaveBeenCalledWith(SUMMARY_URL, expect.objectContaining({ method: 'DELETE' }));
  });

  it('sem resumo nem eventos, diz que não há nada', async () => {
    stubApi([{ summary: null, events: [] }]);
    const view = await openRecord(true);
    expect(within(view).getByText('Esta sessão ainda não tem resumo.')).toBeTruthy();
    expect(within(view).getByText('Nenhum evento nesta sessão.')).toBeTruthy();
  });

  it('avisa quando a mudança falha', async () => {
    stubApi([GM_RECORD], { status: 404, body: { error: 'not_found' } });
    const view = await openRecord(true);
    fireEvent.click(within(await proposal(view)).getByRole('button', { name: 'Aprovar' }));
    expect((await within(view).findByRole('alert')).textContent).toBe('Não foi possível salvar a mudança. Recarregue e tente de novo.');
  });

  it('o botão abre e fecha o registro', async () => {
    stubApi([GM_RECORD]);
    await openRecord(true);
    const button = screen.getByRole('button', { name: 'Registro' });
    expect(button.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(button);
    expect(screen.queryByRole('group', { name: 'Registro da sessão 2' })).toBeNull();
  });

  it('mostra tudo só como texto', async () => {
    const hostile = '<img src="https://evil.test/x.png">';
    stubApi([{ summary: { content: hostile, status: 'proposed' }, events: [{ ...PROPOSED, description: hostile, sourceAuthor: hostile, suggestedNames: [hostile], participants: [{ ...KENJI, name: hostile }] }] }]);
    const view = await openRecord(true);
    await proposal(view);
    expect(document.querySelector('img')).toBeNull();
  });
});
