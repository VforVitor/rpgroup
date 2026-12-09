// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Campaigns } from '../src/Campaigns.tsx';
import type { Campaign } from '../src/api.ts';

const API_URL = 'http://api.test';
const TOKEN = 'token-da-ana';
const NARUTO = { id: 'b0000000-0000-4000-8000-000000000001', name: 'Naruto Shinobi no Sho' };
const OTHER = { id: 'b0000000-0000-4000-8000-000000000002', name: 'Outro Sistema' };
const NEW_ID = 'c0000000-0000-4000-8000-000000000099';
const CAMPAIGN_B: Campaign = { id: 'c0000000-0000-4000-8000-00000000000b', name: 'Campanha B', role: 'player', ruleset: NARUTO.name };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type Reply = { status?: number; body: unknown };

/** API falsa: cada rota responde com a próxima resposta da fila dela (a última se repete). */
function stubApi(routes: { campaigns: Reply[]; rulesets?: Reply; create?: Reply | Promise<Reply> }) {
  const queue = [...routes.campaigns];
  const respond = (reply: Reply) => new Response(JSON.stringify(reply.body), { status: reply.status ?? 200 });
  const fetchFn = vi.fn<typeof fetch>(async (input, init) => {
    const url = input instanceof Request ? input.url : input.toString();
    if (url === `${API_URL}/rulesets`) return respond(routes.rulesets ?? { body: { rulesets: [NARUTO, OTHER] } });
    if (url === `${API_URL}/campaigns` && init?.method === 'POST') {
      return respond(await (routes.create ?? { status: 201, body: { id: NEW_ID } }));
    }
    if (url === `${API_URL}/campaigns`) return respond((queue.length > 1 ? queue.shift() : queue[0]) as Reply);
    throw new Error(`rota inesperada: ${url}`);
  });
  vi.stubGlobal('fetch', fetchFn);
  return fetchFn;
}

const posts = (fetchFn: ReturnType<typeof stubApi>) => fetchFn.mock.calls.filter(([, init]) => init?.method === 'POST');

function createNamed(name: string) {
  fireEvent.change(screen.getByLabelText('Nome da campanha'), { target: { value: name } });
  fireEvent.click(screen.getByRole('button', { name: 'Criar campanha' }));
}

describe('Campaigns', () => {
  it('lista as campanhas com o papel e o sistema, buscando com o JWT do usuário', async () => {
    const fetchFn = stubApi({
      campaigns: [{ body: { campaigns: [{ ...CAMPAIGN_B, name: 'Campanha A', role: 'gm' }, CAMPAIGN_B] } }],
    });
    render(<Campaigns apiUrl={API_URL} accessToken={TOKEN} />);

    const list = await screen.findByRole('list', { name: 'Suas campanhas' });
    // Cada campanha é um link para a página dela, com o papel e o sistema.
    expect(within(list).getAllByRole('listitem').map((li) => [within(li).getByRole('link').textContent, within(li).getByRole('link').getAttribute('href'), li.querySelector('p')?.textContent])).toEqual([
      ['Campanha A', `#/campanhas/${CAMPAIGN_B.id}`, 'Mestre · Naruto Shinobi no Sho'],
      ['Campanha B', `#/campanhas/${CAMPAIGN_B.id}`, 'Jogador · Naruto Shinobi no Sho'],
    ]);
    expect(within(list).queryAllByRole('button')).toEqual([]);
    expect(fetchFn).toHaveBeenCalledWith(`${API_URL}/campaigns`, { headers: { Authorization: `Bearer ${TOKEN}` } });
    expect(fetchFn).toHaveBeenCalledWith(`${API_URL}/rulesets`, { headers: { Authorization: `Bearer ${TOKEN}` } });
  });

  it('entrar com código e criar campanha ficam recolhidos quando já há campanhas, e abertos quando não há', async () => {
    stubApi({ campaigns: [{ body: { campaigns: [CAMPAIGN_B] } }] });
    render(<Campaigns apiUrl={API_URL} accessToken={TOKEN} />);
    await screen.findByRole('list', { name: 'Suas campanhas' });
    const summaries = ['Entrar com um código de convite', 'Criar uma campanha'];
    expect(summaries.map((text) => screen.getByText(text).closest('details')?.open)).toEqual([false, false]);
    cleanup();
    stubApi({ campaigns: [{ body: { campaigns: [] } }] });
    render(<Campaigns apiUrl={API_URL} accessToken={TOKEN} />);
    await screen.findByText(/Você ainda não participa de nenhuma campanha/);
    expect(summaries.map((text) => screen.getByText(text).closest('details')?.open)).toEqual([true, true]);
  });

  it('explica por que criar uma campanha quando o usuário não tem nenhuma', async () => {
    stubApi({ campaigns: [{ body: { campaigns: [] } }] });
    render(<Campaigns apiUrl={API_URL} accessToken={TOKEN} />);
    expect(await screen.findByText(/Você ainda não participa de nenhuma campanha/)).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('cria a campanha com o nome sem espaços nas pontas e o sistema escolhido, e atualiza a lista', async () => {
    const fetchFn = stubApi({
      campaigns: [
        { body: { campaigns: [] } },
        { body: { campaigns: [{ id: NEW_ID, name: 'Konoha', role: 'gm', ruleset: OTHER.name }] } },
      ],
    });
    render(<Campaigns apiUrl={API_URL} accessToken={TOKEN} />);

    const select = await screen.findByLabelText<HTMLSelectElement>('Sistema');
    expect(select.value).toBe(NARUTO.id);
    fireEvent.change(select, { target: { value: OTHER.id } });
    createNamed('  Konoha  ');

    const status = await screen.findByRole('status');
    expect(status.textContent).toBe('Campanha “Konoha” criada. Você é o mestre. Abrir a campanha');
    expect(within(status).getByRole('link', { name: 'Abrir a campanha' }).getAttribute('href')).toBe(`#/campanhas/${NEW_ID}`);
    expect(posts(fetchFn)).toEqual([
      [
        `${API_URL}/campaigns`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Konoha', rulesetId: OTHER.id }),
        },
      ],
    ]);
    expect(screen.getByRole('listitem').textContent).toBe('KonohaMestre · Outro Sistema');
    expect(screen.getByLabelText<HTMLInputElement>('Nome da campanha').value).toBe('');
  });

  it('não envia um nome vazio', async () => {
    const fetchFn = stubApi({ campaigns: [{ body: { campaigns: [] } }] });
    render(<Campaigns apiUrl={API_URL} accessToken={TOKEN} />);
    await screen.findByLabelText('Nome da campanha');
    fireEvent.submit(screen.getByRole('form', { name: 'Nova campanha' }));
    fireEvent.change(screen.getByLabelText('Nome da campanha'), { target: { value: '   ' } });
    fireEvent.submit(screen.getByRole('form', { name: 'Nova campanha' }));
    expect(posts(fetchFn)).toHaveLength(0);
  });

  it('não envia outra criação enquanto a anterior não termina', async () => {
    let finish: (reply: Reply) => void = () => undefined;
    const pending = new Promise<Reply>((resolve) => { finish = resolve; });
    const fetchFn = stubApi({ campaigns: [{ body: { campaigns: [] } }], create: pending });
    render(<Campaigns apiUrl={API_URL} accessToken={TOKEN} />);
    await screen.findByLabelText('Nome da campanha');

    createNamed('Konoha');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Criar campanha' }).disabled).toBe(true);
    fireEvent.submit(screen.getByRole('form', { name: 'Nova campanha' }));
    expect(posts(fetchFn)).toHaveLength(1);

    finish({ status: 201, body: { id: NEW_ID } });
    await screen.findByRole('status');
  });

  it('mostra um erro genérico quando a criação falha, sem perder o nome digitado', async () => {
    stubApi({ campaigns: [{ body: { campaigns: [] } }], create: { status: 500, body: { error: 'internal_error' } } });
    render(<Campaigns apiUrl={API_URL} accessToken={TOKEN} />);
    await screen.findByLabelText('Nome da campanha');

    createNamed('Konoha');

    expect((await screen.findByRole('alert')).textContent).toBe('Não foi possível criar a campanha. Tente de novo.');
    expect(screen.getByLabelText<HTMLInputElement>('Nome da campanha').value).toBe('Konoha');
  });

  it('mostra um erro genérico quando não consegue carregar', async () => {
    stubApi({ campaigns: [{ status: 401, body: { error: 'unauthorized' } }] });
    render(<Campaigns apiUrl={API_URL} accessToken={TOKEN} />);
    expect((await screen.findByRole('alert')).textContent).toBe('Não foi possível carregar as suas campanhas.');
    expect(document.body.textContent).not.toContain('unauthorized');
  });

  it('mostra o nome da campanha só como texto', async () => {
    const hostile = '<img src="https://evil.test/x.png" onerror="alert(1)">';
    stubApi({ campaigns: [{ body: { campaigns: [{ ...CAMPAIGN_B, name: hostile }] } }] });
    const { container } = render(<Campaigns apiUrl={API_URL} accessToken={TOKEN} />);
    await screen.findByRole('listitem');
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain(hostile);
  });
});
