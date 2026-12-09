// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SessionTab } from '../src/router.ts';
import { SessionPage, stepsFor } from '../src/SessionPage.tsx';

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
function stubApi(campaigns: Response = new Response(JSON.stringify({ campaigns: [GM, PLAYER] })), sessions: unknown[] = [S2, S1]) {
  const fetchFn = vi.fn<typeof fetch>((input) => {
    const url = input instanceof Request ? input.url : input.toString();
    const path = url.replace(API_URL, '');
    if (path === '/campaigns') return Promise.resolve(campaigns.clone());
    if (path.endsWith('/sessions')) return Promise.resolve(new Response(JSON.stringify({ sessions })));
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
    expect(screen.getByRole('link', { name: 'Voltar para Campanha A' }).getAttribute('href')).toBe(`#/campanhas/${GM.id}`);
    expect(fetchFn).toHaveBeenCalledWith(`${API_URL}/campaigns/${GM.id}/sessions`, { headers: { Authorization: `Bearer ${TOKEN}` } });
  });

  it('sem data, mostra só a campanha', async () => {
    stubApi();
    const { container } = renderPage(GM.id, S1.id);
    expect(await screen.findByRole('heading', { level: 1, name: 'Sessão 1' })).toBeTruthy();
    expect(container.querySelector('.banner-kicker')?.textContent).toBe('Campanha A');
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

  it.each([
    ['mestre na aba Anotações', 'gm', 'anotacoes', [['1Anotações', null, 'step'], ['2Aprovar', 'registro', null], ['3Jogadores veem', null, null]]],
    ['mestre na aba Registro', 'gm', 'registro', [['1Anotações', 'anotacoes', null], ['2Aprovar', null, 'step'], ['3Jogadores veem', null, null]]],
    ['jogador na aba Anotações', 'player', 'anotacoes', [['1Anotar', null, 'step'], ['2Mestre aprova', null, null], ['3Ler o registro', 'registro', null]]],
    ['jogador na aba Registro', 'player', 'registro', [['1Anotar', 'anotacoes', null], ['2Mestre aprova', null, null], ['3Ler o registro', null, 'step']]],
  ] as const)('as etapas da sessão: %s', async (_case, role, tab, expected) => {
    stubApi();
    renderPage(role === 'gm' ? GM.id : PLAYER.id, S2.id, tab);
    const steps = await screen.findByRole('list', { name: 'Etapas da sessão' });
    const base = `#/campanhas/${role === 'gm' ? GM.id : PLAYER.id}/sessoes/${S2.id}`;
    const href = (t: string | null) => (t === null ? null : t === 'registro' ? base : `${base}/${t}`);
    expect(
      within(steps)
        .getAllByRole('listitem')
        .map((li) => [(li.querySelector('.step-number')?.textContent ?? '') + (li.querySelector('strong')?.textContent ?? ''), li.querySelector('a')?.getAttribute('href') ?? null, li.getAttribute('aria-current')]),
    ).toEqual(expected.map(([label, t, current]) => [label, href(t), current]));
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
    expect(screen.getByRole('link', { name: 'Voltar para Sessões' }).getAttribute('href')).toBe(`#/campanhas/${GM.id}`);
  });

  it('avisa quando não consegue carregar', async () => {
    stubApi(new Response('{}', { status: 500 }));
    renderPage(GM.id, S2.id);
    expect((await screen.findByRole('alert')).textContent).toBe('Não foi possível carregar a sessão.');
  });
});

describe('stepsFor: o que está feito em cada etapa', () => {
  const summary = (steps: ReturnType<typeof stepsFor>) => steps.map((s) => [s.label, s.detail, s.done]);

  it.each([
    ['sessão vazia', { notes: 0, pending: 0, approved: 0 }, [['Anotações', 'Ainda nenhuma', false], ['Aprovar', 'Nada na fila', false], ['Jogadores veem', 'Só o aprovado e visível', false]]],
    ['com anotações e fila', { notes: 1, pending: 1, approved: 0 }, [['Anotações', '1 anotação', true], ['Aprovar', '1 pendente', false], ['Jogadores veem', 'Só o aprovado e visível', false]]],
    ['fila em dia', { notes: 2, pending: 0, approved: 3 }, [['Anotações', '2 anotações', true], ['Aprovar', 'Fila em dia', true], ['Jogadores veem', 'Só o aprovado e visível', false]]],
    ['ainda há pendências, com algo aprovado', { notes: 2, pending: 2, approved: 3 }, [['Anotações', '2 anotações', true], ['Aprovar', '2 pendentes', false], ['Jogadores veem', 'Só o aprovado e visível', false]]],
  ] as const)('mestre, %s', (_case, counts, expected) => {
    expect(summary(stepsFor('gm', counts))).toEqual(expected);
  });

  it.each([
    ['sessão vazia', { notes: 0, pending: 0, approved: 0 }, [['Anotar', 'Envie o que lembrar', false], ['Mestre aprova', 'Nada aparece antes', false], ['Ler o registro', 'Ainda nada aprovado', false]]],
    ['enviou e já tem registro', { notes: 1, pending: 0, approved: 2 }, [['Anotar', 'Você enviou 1 anotação', true], ['Mestre aprova', 'Nada aparece antes', true], ['Ler o registro', '2 eventos', false]]],
    ['um evento', { notes: 3, pending: 0, approved: 1 }, [['Anotar', 'Você enviou 3 anotações', true], ['Mestre aprova', 'Nada aparece antes', true], ['Ler o registro', '1 evento', false]]],
  ] as const)('jogador, %s', (_case, counts, expected) => {
    expect(summary(stepsFor('player', counts))).toEqual(expected);
  });
});

describe('etapas feitas na página', () => {
  it('a etapa feita mostra o sinal de feito, com texto para o leitor de tela', async () => {
    stubApi(undefined, [{ ...S2, notes: 2, pending: 0, approved: 1 }, S1]);
    renderPage(GM.id, S2.id, 'registro');
    const steps = within(await screen.findByRole('list', { name: 'Etapas da sessão' })).getAllByRole('listitem');
    expect(steps.map((li) => [li.className, li.querySelector('.step-number')?.textContent])).toEqual([
      ['done', 'Feito: '],
      ['current done', 'Feito: '],
      ['', '3'],
    ]);
  });
});

describe('as etapas acompanham o que muda na sessão', () => {
  const EVENT = {
    id: 'd5000000-0000-4000-8000-000000000001', description: 'Luta na ponte', status: 'proposed', visibility: 'gm_only',
    participants: [], suggestedNames: [], sourceAuthor: 'Carla',
  };

  const NOTE = { id: 'd4000000-0000-4000-8000-000000000001', content: 'Kenji lutou na ponte.', createdAt: '2026-12-08T10:00:00+00:00', author: 'Carla', mine: false };

  /** API falsa em que as contagens da sessão mudam a cada leitura, na ordem dada. */
  function stubChanging(counts: { notes: number; pending: number; approved: number }[]) {
    const queue = [...counts];
    const fetchFn = vi.fn<typeof fetch>((input, init) => {
      const url = input instanceof Request ? input.url : input.toString();
      const path = url.replace(API_URL, '');
      const method = init?.method ?? 'GET';
      const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
      if (path === '/campaigns') return json({ campaigns: [GM, PLAYER] });
      if (path.endsWith('/sessions')) return json({ sessions: [{ ...S2, ...(queue.length > 1 ? queue.shift() : queue[0]) }] });
      if (path.endsWith('/record')) return json({ summary: null, events: [EVENT] });
      if (path.endsWith('/characters')) return json({ characters: [] });
      if (path.includes('/events/') && method === 'PATCH') return Promise.resolve(new Response(null, { status: 204 }));
      if (path.endsWith('/notes') && method === 'POST') return json({ id: 'd4000000-0000-4000-8000-000000000009' }, 201);
      if (path.endsWith('/notes')) return json({ notes: [NOTE] });
      if (path.endsWith(`/notes/${NOTE.id}/extract`) && method === 'POST') return json({ summary: 'created', events: [] }, 201);
      return Promise.reject(new Error(`rota inesperada: ${method} ${path}`));
    });
    vi.stubGlobal('fetch', fetchFn);
    return fetchFn;
  }

  const stepClasses = async () =>
    within(await screen.findByRole('list', { name: 'Etapas da sessão' }))
      .getAllByRole('listitem')
      .map((li) => li.className);

  it('aprovar na fila atualiza a etapa "Aprovar"', async () => {
    stubChanging([{ notes: 1, pending: 1, approved: 0 }, { notes: 1, pending: 0, approved: 1 }]);
    renderPage(GM.id, S2.id, 'registro');
    expect(await stepClasses()).toEqual(['done', 'current', '']);
    fireEvent.click(await screen.findByRole('button', { name: 'Aprovar' }));
    await vi.waitFor(async () => { expect(await stepClasses()).toEqual(['done', 'current done', '']); });
  });

  it('extrair os eventos de uma anotação atualiza a fila na etapa "Aprovar"', async () => {
    stubChanging([{ notes: 1, pending: 0, approved: 0 }, { notes: 1, pending: 3, approved: 0 }]);
    renderPage(GM.id, S2.id, 'anotacoes');
    const approveDetail = async () =>
      within(await screen.findByRole('list', { name: 'Etapas da sessão' })).getAllByRole('listitem')[1]?.querySelector('.step-detail')?.textContent;
    expect(await approveDetail()).toBe('Nada na fila');
    fireEvent.click(await screen.findByRole('button', { name: 'Extrair eventos' }));
    await vi.waitFor(async () => { expect(await approveDetail()).toBe('3 pendentes'); });
  });

  it('enviar uma anotação atualiza a etapa "Anotar" do jogador', async () => {
    stubChanging([{ notes: 0, pending: 0, approved: 0 }, { notes: 1, pending: 0, approved: 0 }]);
    renderPage(PLAYER.id, S2.id, 'anotacoes');
    expect(await stepClasses()).toEqual(['current', '', '']);
    fireEvent.change(await screen.findByLabelText('Sua anotação'), { target: { value: 'Kenji lutou na ponte.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar anotação' }));
    await vi.waitFor(async () => { expect(await stepClasses()).toEqual(['current done', '', '']); });
  });
});
