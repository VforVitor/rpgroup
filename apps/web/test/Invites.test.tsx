// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CampaignPage } from '../src/CampaignPage.tsx';
import { Campaigns } from '../src/Campaigns.tsx';

const API_URL = 'http://api.test';
const TOKEN = 'token-da-ana';
const NARUTO = { id: 'b0000000-0000-4000-8000-000000000001', name: 'Naruto Shinobi no Sho' };
const GM_CAMPAIGN = { id: 'c0000000-0000-4000-8000-00000000000a', name: 'Campanha A', role: 'gm', ruleset: NARUTO.name };
const PLAYER_CAMPAIGN = { id: 'c0000000-0000-4000-8000-00000000000b', name: 'Next Gen', role: 'player', ruleset: NARUTO.name };
const CODE = '0123456789abcdef0123456789abcdef';
const INVITE = { id: 'd2000000-0000-4000-8000-000000000001', createdAt: '2026-12-07T10:00:00Z', expiresAt: '2026-12-14T10:00:00Z' };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type Reply = { status?: number; body?: unknown };
type Routes = { campaigns?: unknown[][]; invites?: unknown[][]; create?: Reply; revoke?: Reply; join?: Reply | Promise<Reply> };

/** API falsa. As listas de campanhas e de convites mudam a cada leitura, na ordem dada. */
function stubApi(routes: Routes) {
  const campaigns = [...(routes.campaigns ?? [[GM_CAMPAIGN]])];
  const invites = [...(routes.invites ?? [[]])];
  const next = <T,>(queue: T[]) => (queue.length > 1 ? queue.shift() : queue[0]) as T;
  const respond = (reply: Reply) =>
    reply.body === undefined ? new Response(null, { status: reply.status ?? 204 }) : new Response(JSON.stringify(reply.body), { status: reply.status ?? 200 });
  const fetchFn = vi.fn<typeof fetch>(async (input, init) => {
    const url = input instanceof Request ? input.url : input.toString();
    const method = init?.method ?? 'GET';
    const path = url.replace(API_URL, '');
    if (path === '/rulesets') return respond({ body: { rulesets: [NARUTO] } });
    if (path === '/campaigns' && method === 'GET') return respond({ body: { campaigns: next(campaigns) } });
    if (path === '/campaigns/join') return respond(await (routes.join ?? { body: { campaignId: PLAYER_CAMPAIGN.id } }));
    if (path === `/campaigns/${GM_CAMPAIGN.id}/invites` && method === 'GET') return respond({ body: { invites: next(invites) } });
    if (path === `/campaigns/${GM_CAMPAIGN.id}/invites` && method === 'POST') {
      return respond(routes.create ?? { status: 201, body: { id: INVITE.id, code: CODE, expiresAt: INVITE.expiresAt } });
    }
    if (path === `/campaigns/${GM_CAMPAIGN.id}/invites/${INVITE.id}` && method === 'DELETE') return respond(routes.revoke ?? { status: 204 });
    throw new Error(`rota inesperada: ${method} ${path}`);
  });
  vi.stubGlobal('fetch', fetchFn);
  return fetchFn;
}

const calls = (fetchFn: ReturnType<typeof stubApi>, method: string) => fetchFn.mock.calls.filter(([, init]) => (init?.method ?? 'GET') === method);

/** A aba Convites da página da Campanha A. */
async function openInvites() {
  render(<CampaignPage apiUrl={API_URL} accessToken={TOKEN} campaignId={GM_CAMPAIGN.id} tab="convites" />);
  return screen.findByRole('group', { name: 'Convites de Campanha A' });
}

describe('convites do mestre (ADR-50)', () => {
  it('a aba Convites só aparece para o mestre; o jogador que abre o endereço não vê o painel', async () => {
    stubApi({ campaigns: [[GM_CAMPAIGN, PLAYER_CAMPAIGN]] });
    render(<CampaignPage apiUrl={API_URL} accessToken={TOKEN} campaignId={GM_CAMPAIGN.id} tab="sessoes" />);
    expect(within(await screen.findByRole('navigation', { name: 'Seções da campanha' })).queryByRole('link', { name: 'Convites' })).not.toBeNull();
    cleanup();
    render(<CampaignPage apiUrl={API_URL} accessToken={TOKEN} campaignId={PLAYER_CAMPAIGN.id} tab="convites" />);
    expect(within(await screen.findByRole('navigation', { name: 'Seções da campanha' })).queryByRole('link', { name: 'Convites' })).toBeNull();
    expect(screen.getByText('Só o mestre convida jogadores.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Gerar convite' })).toBeNull();
  });

  it('gera o convite com o JWT e mostra o código uma vez, com a validade', async () => {
    const fetchFn = stubApi({ invites: [[], [INVITE]] });
    const panel = await openInvites();
    fireEvent.click(within(panel).getByRole('button', { name: 'Gerar convite' }));

    expect((await within(panel).findByText(CODE)).tagName).toBe('CODE');
    expect(within(panel).getByRole('status').textContent).toContain('válido até 14/12/2026');
    expect(await within(panel).findByRole('list', { name: 'Convites válidos' })).toBeTruthy();
    expect(calls(fetchFn, 'POST')).toEqual([
      [`${API_URL}/campaigns/${GM_CAMPAIGN.id}/invites`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}` } }],
    ]);
  });

  it('revoga um convite e tira o código da tela', async () => {
    const fetchFn = stubApi({ invites: [[], [INVITE], []] });
    const panel = await openInvites();
    fireEvent.click(within(panel).getByRole('button', { name: 'Gerar convite' }));
    fireEvent.click(await within(panel).findByRole('button', { name: 'Revogar' }));

    await vi.waitFor(() => { expect(within(panel).queryByRole('list', { name: 'Convites válidos' })).toBeNull(); });
    expect(within(panel).queryByText(CODE)).toBeNull();
    expect(calls(fetchFn, 'DELETE')).toEqual([
      [`${API_URL}/campaigns/${GM_CAMPAIGN.id}/invites/${INVITE.id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${TOKEN}` } }],
    ]);
  });

  it('mostra um erro genérico quando não consegue gerar', async () => {
    stubApi({ create: { status: 403, body: { error: 'forbidden' } } });
    const panel = await openInvites();
    fireEvent.click(within(panel).getByRole('button', { name: 'Gerar convite' }));
    expect((await within(panel).findByRole('alert')).textContent).toBe('Não foi possível gerar o convite.');
  });
});

describe('entrar com código', () => {
  function join(code: string) {
    const form = screen.getByRole('form', { name: 'Entrar com código' });
    fireEvent.change(within(form).getByLabelText('Código do convite'), { target: { value: code } });
    fireEvent.click(within(form).getByRole('button', { name: 'Entrar' }));
  }

  it('entra com o código sem espaços nas pontas, atualiza a lista e diz em que campanha entrou', async () => {
    const fetchFn = stubApi({ campaigns: [[], [PLAYER_CAMPAIGN]] });
    render(<Campaigns apiUrl={API_URL} accessToken={TOKEN} />);
    await screen.findByRole('form', { name: 'Entrar com código' });
    join(`  ${CODE} `);

    const status = await screen.findByText(/Você entrou na campanha/);
    expect(status.textContent).toBe('Você entrou na campanha “Next Gen” como jogador. Abrir a campanha');
    expect(within(status).getByRole('link', { name: 'Abrir a campanha' }).getAttribute('href')).toBe(`#/campanhas/${PLAYER_CAMPAIGN.id}`);
    expect(screen.getByRole('listitem').textContent).toBe('Next GenJogador · Naruto Shinobi no Sho');
    expect(calls(fetchFn, 'POST')).toEqual([
      [
        `${API_URL}/campaigns/join`,
        { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ code: CODE }) },
      ],
    ]);
    expect(screen.getByLabelText<HTMLInputElement>('Código do convite').value).toBe('');
  });

  it('código inválido mostra um erro só, sem dizer o motivo, e mantém o que foi digitado', async () => {
    stubApi({ campaigns: [[]], join: { status: 400, body: { error: 'invalid_invite' } } });
    render(<Campaigns apiUrl={API_URL} accessToken={TOKEN} />);
    await screen.findByRole('form', { name: 'Entrar com código' });
    join('errado');
    expect((await screen.findByRole('alert')).textContent).toBe('Não foi possível entrar com esse código. Confira com o mestre.');
    expect(screen.getByLabelText<HTMLInputElement>('Código do convite').value).toBe('errado');
  });

  it('não envia código vazio nem duas vezes ao mesmo tempo', async () => {
    let finish: (reply: Reply) => void = () => undefined;
    const fetchFn = stubApi({ campaigns: [[], [PLAYER_CAMPAIGN]], join: new Promise<Reply>((r) => { finish = r; }) });
    render(<Campaigns apiUrl={API_URL} accessToken={TOKEN} />);
    const form = await screen.findByRole('form', { name: 'Entrar com código' });
    fireEvent.submit(form);
    expect(calls(fetchFn, 'POST')).toHaveLength(0);

    join(CODE);
    expect(within(form).getByRole<HTMLButtonElement>('button', { name: 'Entrar' }).disabled).toBe(true);
    fireEvent.submit(form);
    expect(calls(fetchFn, 'POST')).toHaveLength(1);
    finish({ body: { campaignId: PLAYER_CAMPAIGN.id } });
    await screen.findByText(/Você entrou na campanha/);
  });
});
