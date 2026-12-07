// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sheetDiff, techniqueLabel } from '../src/CharacterChanges.tsx';
import { CharactersPanel } from '../src/Characters.tsx';

const API_URL = 'http://api.test';
const TOKEN = 'token-da-carla';
const CAMPAIGN_ID = 'c0000000-0000-4000-8000-00000000000a';
const BASE = `${API_URL}/campaigns/${CAMPAIGN_ID}/characters`;
const SESSIONS = `${API_URL}/campaigns/${CAMPAIGN_ID}/sessions`;

const KENJI_ID = 'd0000000-0000-4000-8000-000000000001';
const KENJI_URL = `${BASE}/${KENJI_ID}`;
const TECHNIQUE_ID = 'd2000000-0000-4000-8000-000000000001';
const KENJI = {
  id: KENJI_ID,
  name: 'Kenji',
  kind: 'pc',
  visibility: 'public',
  ownedByMe: true,
  techniques: [{ name: 'Canhão', customName: 'Kaminari Dama', powerLevel: 1 }],
};
const HANA = { id: 'd0000000-0000-4000-8000-000000000002', name: 'Hana', kind: 'pc', visibility: 'public', ownedByMe: false, techniques: [] };

const SHEET = { campaignLevel: 4, attributes: { agility: 3, vigor: 1 }, aptitudes: ['Reflexos'] };
const DETAILS = {
  ...KENJI,
  sheet: SHEET,
  techniques: [{ id: TECHNIQUE_ID, entryId: 'e0000000-0000-4000-8000-000000000002', name: 'Canhão', customName: 'Kaminari Dama', powerLevel: 1 }],
};
const S2 = { id: 'f1000000-0000-4000-8000-000000000002', number: 2, playedOn: '2026-11-21' };
const S1 = { id: 'f1000000-0000-4000-8000-000000000001', number: 1, playedOn: null };
const RAIO = {
  id: 'e0000000-0000-4000-8000-000000000003',
  kind: 'effect',
  name: 'Raio',
  source: 'Livro Básico, p. 96',
  sourcePath: 'Poderes > Ninpou > Raio',
  data: {},
  body: 'Texto.',
  techniques: [],
};
const REPORT = {
  computed: { vitality: 33, chakra: 19, initiative: 7, combat: {}, points: {} },
  divergences: [],
  violations: [],
};

const CHANGE = {
  id: 'd3000000-0000-4000-8000-000000000001',
  changedAt: '2026-12-07T12:00:00+00:00',
  changedBy: 'Carla',
  sessionNumber: 2,
  reason: 'Pontos da sessão 2',
  sheetBefore: SHEET,
  sheetAfter: { ...SHEET, attributes: { agility: 4, vigor: 1 }, aptitudes: ['Reflexos', 'Diligente'] },
  techniquesAdded: [{ name: 'Raio', customName: 'Raijin', powerLevel: 2 }],
  techniquesRemoved: [{ name: 'Canhão', customName: null, powerLevel: null }],
};
const OLD_CHANGE = {
  ...CHANGE,
  id: 'd3000000-0000-4000-8000-000000000002',
  changedAt: '2026-11-21T12:00:00+00:00',
  changedBy: null,
  sessionNumber: null,
  reason: 'Ajuste',
  sheetBefore: null,
  sheetAfter: null,
  techniquesAdded: [{ name: null, customName: null, powerLevel: 3 }],
  techniquesRemoved: [],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type Reply = { status?: number; body?: unknown };
type Routes = { details?: Reply; sessions?: unknown[]; changes?: Reply; apply?: Reply };

function stubApi(routes: Routes = {}) {
  const respond = (reply: Reply) =>
    reply.body === undefined ? new Response(null, { status: reply.status ?? 204 }) : new Response(JSON.stringify(reply.body), { status: reply.status ?? 200 });
  const fetchFn = vi.fn<typeof fetch>((input, init) => {
    const url = input instanceof Request ? input.url : input.toString();
    const method = init?.method ?? 'GET';
    if (url === BASE && method === 'GET') return Promise.resolve(respond({ body: { characters: [KENJI, HANA] } }));
    if (url === KENJI_URL && method === 'GET') return Promise.resolve(respond(routes.details ?? { body: { character: DETAILS } }));
    if (url === SESSIONS && method === 'GET') return Promise.resolve(respond({ body: { sessions: routes.sessions ?? [S2, S1] } }));
    if (url.endsWith('/changes') && method === 'GET') return Promise.resolve(respond(routes.changes ?? { body: { changes: [CHANGE, OLD_CHANGE] } }));
    if (url === `${KENJI_URL}/changes` && method === 'POST') return Promise.resolve(respond(routes.apply ?? { status: 201, body: { id: CHANGE.id } }));
    if (url === `${BASE}/validate`) return Promise.resolve(respond({ body: { ok: true, report: REPORT } }));
    if (url.startsWith(`${API_URL}/rules/search`)) return Promise.resolve(respond({ body: { results: [RAIO] } }));
    return Promise.reject(new Error(`rota inesperada: ${method} ${url}`));
  });
  vi.stubGlobal('fetch', fetchFn);
  return fetchFn;
}

const appliedChanges = (fetchFn: ReturnType<typeof stubApi>) =>
  fetchFn.mock.calls
    .filter(([u, init]) => u === `${KENJI_URL}/changes` && init?.method === 'POST')
    .map(([, init]) => JSON.parse(init?.body as string) as unknown);

function renderPanel(isGm = false) {
  render(<CharactersPanel apiUrl={API_URL} accessToken={TOKEN} campaignId={CAMPAIGN_ID} campaignName="Campanha A" isGm={isGm} />);
}

async function item(name: string) {
  const items = await screen.findAllByRole('listitem');
  const found = items.find((li) => li.querySelector('strong')?.textContent === name);
  if (!found) throw new Error(`sem ${name}`);
  return found;
}

async function openChange() {
  renderPanel();
  fireEvent.click(within(await item('Kenji')).getByRole('button', { name: 'Mudar ficha' }));
  return screen.findByRole('form', { name: 'Mudar ficha de Kenji' });
}

const typeReason = (form: HTMLElement, text: string) => { fireEvent.change(within(form).getByLabelText('Motivo'), { target: { value: text } }); };
const typeSheet = (form: HTMLElement, text: string) => { fireEvent.change(within(form).getByLabelText('Ficha (JSON)'), { target: { value: text } }); };

describe('quem pode mudar', () => {
  it('o jogador vê "Mudar ficha" só no próprio PC, e "Histórico" em todos', async () => {
    stubApi();
    renderPanel();
    const kenji = await item('Kenji');
    const hana = await item('Hana');
    expect(within(kenji).queryByRole('button', { name: 'Mudar ficha' })).not.toBeNull();
    expect(within(hana).queryByRole('button', { name: 'Mudar ficha' })).toBeNull();
    expect(within(hana).queryByRole('button', { name: 'Histórico' })).not.toBeNull();
  });

  it('o mestre vê "Mudar ficha" em todos', async () => {
    stubApi();
    renderPanel(true);
    expect(within(await item('Hana')).queryByRole('button', { name: 'Mudar ficha' })).not.toBeNull();
  });
});

describe('mudar a ficha', () => {
  it('abre com a ficha atual, as técnicas atuais e a sessão mais recente escolhida', async () => {
    const fetchFn = stubApi();
    const form = await openChange();
    expect(JSON.parse(within(form).getByLabelText<HTMLTextAreaElement>('Ficha (JSON)').value)).toEqual(SHEET);
    expect(within(form).getByLabelText<HTMLSelectElement>('Sessão').value).toBe(S2.id);
    expect(within(form).getByLabelText('Tirar Kaminari Dama (Canhão), nível 1')).toBeTruthy();
    expect(fetchFn).toHaveBeenCalledWith(KENJI_URL, { headers: { Authorization: `Bearer ${TOKEN}` } });
  });

  it('envia a ficha nova, a técnica tirada, a técnica nova, a sessão e o motivo, e fecha', async () => {
    const fetchFn = stubApi();
    const form = await openChange();
    typeSheet(form, JSON.stringify({ ...SHEET, attributes: { agility: 4, vigor: 1 } }));
    fireEvent.click(within(form).getByLabelText('Tirar Kaminari Dama (Canhão), nível 1'));
    fireEvent.change(within(form).getByLabelText('Buscar técnica no livro'), { target: { value: 'raio' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Buscar técnica' }));
    fireEvent.click(await within(form).findByRole('button', { name: 'Adicionar' }));
    fireEvent.change(within(form).getByLabelText('Nome personalizado'), { target: { value: ' Raijin ' } });
    fireEvent.change(within(form).getByLabelText('Nível do poder'), { target: { value: '2' } });
    fireEvent.change(within(form).getByLabelText('Sessão'), { target: { value: S1.id } });
    typeReason(form, '  Pontos da sessão 1 ');
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar mudança' }));

    expect((await screen.findByRole('status')).textContent).toBe('Mudança em “Kenji” salva.');
    expect(screen.queryByRole('form', { name: 'Mudar ficha de Kenji' })).toBeNull();
    expect(appliedChanges(fetchFn)).toEqual([
      {
        sessionId: S1.id,
        reason: 'Pontos da sessão 1',
        sheet: { ...SHEET, attributes: { agility: 4, vigor: 1 } },
        addTechniques: [{ entryId: RAIO.id, customName: 'Raijin', powerLevel: 2 }],
        removeTechniqueIds: [TECHNIQUE_ID],
      },
    ]);
  });

  it('não envia a ficha quando ela não mudou, nem quando fica em branco; "Sem sessão" vai como null', async () => {
    const fetchFn = stubApi();
    const form = await openChange();
    typeSheet(form, JSON.stringify(SHEET));
    fireEvent.click(within(form).getByLabelText('Tirar Kaminari Dama (Canhão), nível 1'));
    fireEvent.change(within(form).getByLabelText('Sessão'), { target: { value: '' } });
    typeReason(form, 'Esqueceu a técnica');
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar mudança' }));
    await screen.findByRole('status');

    const again = await openChange();
    typeSheet(again, '   ');
    fireEvent.click(within(again).getByLabelText('Tirar Kaminari Dama (Canhão), nível 1'));
    typeReason(again, 'De novo');
    fireEvent.click(within(again).getByRole('button', { name: 'Salvar mudança' }));
    await vi.waitFor(() => { expect(appliedChanges(fetchFn)).toHaveLength(2); });

    expect(appliedChanges(fetchFn)).toEqual([
      { sessionId: null, reason: 'Esqueceu a técnica', addTechniques: [], removeTechniqueIds: [TECHNIQUE_ID] },
      { sessionId: S2.id, reason: 'De novo', addTechniques: [], removeTechniqueIds: [TECHNIQUE_ID] },
    ]);
  });

  it('só acrescentar uma técnica já é uma mudança', async () => {
    const fetchFn = stubApi();
    const form = await openChange();
    fireEvent.change(within(form).getByLabelText('Buscar técnica no livro'), { target: { value: 'raio' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Buscar técnica' }));
    fireEvent.click(await within(form).findByRole('button', { name: 'Adicionar' }));
    typeReason(form, 'Aprendeu Raio');
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar mudança' }));
    await screen.findByRole('status');
    expect(appliedChanges(fetchFn)).toEqual([
      { sessionId: S2.id, reason: 'Aprendeu Raio', addTechniques: [{ entryId: RAIO.id }], removeTechniqueIds: [] },
    ]);
  });

  it('avisa quando nada mudou, e não envia', async () => {
    const fetchFn = stubApi();
    const form = await openChange();
    typeReason(form, 'Nada');
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar mudança' }));
    expect((await within(form).findByRole('alert')).textContent).toBe('Nada mudou. Edite a ficha ou escolha técnicas para tirar ou acrescentar.');
    expect(appliedChanges(fetchFn)).toEqual([]);
  });

  it('não envia sem motivo, nem com a ficha fora do JSON', async () => {
    const fetchFn = stubApi();
    const form = await openChange();
    typeSheet(form, '{"campaignLevel": 5}');
    typeReason(form, '   ');
    fireEvent.submit(form);
    typeSheet(form, '{ quebrado');
    typeReason(form, 'Motivo');
    fireEvent.submit(form);
    expect((await within(form).findByRole('alert')).textContent).toBe('A ficha não é um JSON válido.');
    expect(appliedChanges(fetchFn)).toEqual([]);
  });

  it('a técnica desmarcada não sai', async () => {
    const fetchFn = stubApi();
    const form = await openChange();
    const box = within(form).getByLabelText('Tirar Kaminari Dama (Canhão), nível 1');
    fireEvent.click(box);
    fireEvent.click(box);
    typeSheet(form, JSON.stringify({ ...SHEET, campaignLevel: 5 }));
    typeReason(form, 'Subiu de NC');
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar mudança' }));
    await screen.findByRole('status');
    expect(appliedChanges(fetchFn)).toEqual([
      { sessionId: S2.id, reason: 'Subiu de NC', sheet: { ...SHEET, campaignLevel: 5 }, addTechniques: [], removeTechniqueIds: [] },
    ]);
  });

  it('valida a ficha editada antes de salvar', async () => {
    const fetchFn = stubApi();
    const form = await openChange();
    typeSheet(form, JSON.stringify({ ...SHEET, campaignLevel: 5 }));
    fireEvent.click(within(form).getByRole('button', { name: 'Validar ficha' }));
    expect((await within(form).findByRole('group', { name: 'Relatório da ficha' })).textContent).toContain('Vitalidade 33');
    const validated = fetchFn.mock.calls.filter(([u]) => u === `${BASE}/validate`).map(([, init]) => JSON.parse(init?.body as string) as unknown);
    expect(validated).toEqual([{ ...SHEET, campaignLevel: 5 }]);
  });

  it('mostra as regras quebradas e mantém o formulário aberto', async () => {
    stubApi({ apply: { status: 422, body: { error: 'rules_broken', violations: [{ rule: 'skills', message: 'Perícia acima do limite' }] } } });
    const form = await openChange();
    typeSheet(form, JSON.stringify({ ...SHEET, campaignLevel: 5 }));
    typeReason(form, 'Quebrada');
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar mudança' }));
    const alert = await within(form).findByRole('alert');
    expect(alert.textContent).toBe('A ficha quebra regras de criação e a mudança não foi salva:Perícia acima do limite');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it.each([
    [{ status: 400, body: { error: 'invalid_sheet', problems: ['campaignLevel: inválido'] } }, 'A ficha está fora do formato:campaignLevel: inválido'],
    [{ status: 404, body: { error: 'not_found' } }, 'Você não pode mudar este personagem.'],
    [{ status: 400, body: { error: 'invalid_change' } }, 'A mudança foi recusada. Confira as técnicas escolhidas.'],
    [{ status: 400, body: { error: 'invalid_session' } }, 'A sessão escolhida não existe mais. Feche e abra o formulário de novo.'],
    [{ status: 500, body: { error: 'internal_error' } }, 'Não foi possível salvar agora. Tente de novo.'],
  ])('explica a recusa %#', async (apply, message) => {
    stubApi({ apply });
    const form = await openChange();
    typeSheet(form, JSON.stringify({ ...SHEET, campaignLevel: 5 }));
    typeReason(form, 'Motivo');
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar mudança' }));
    expect((await within(form).findByRole('alert')).textContent).toBe(message);
  });

  it('personagem sem ficha abre com a ficha em branco; Cancelar fecha', async () => {
    stubApi({ details: { body: { character: { ...DETAILS, sheet: null, techniques: [] } } }, sessions: [] });
    const form = await openChange();
    expect(within(form).getByLabelText<HTMLTextAreaElement>('Ficha (JSON)').value).toBe('');
    expect(within(form).getByLabelText<HTMLSelectElement>('Sessão').value).toBe('');
    expect(within(form).queryByText('Técnicas atuais')).toBeNull();
    fireEvent.click(within(form).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('form', { name: 'Mudar ficha de Kenji' })).toBeNull();
  });

  it('avisa quando não consegue carregar a ficha', async () => {
    stubApi({ details: { status: 404, body: { error: 'not_found' } } });
    renderPanel();
    fireEvent.click(within(await item('Kenji')).getByRole('button', { name: 'Mudar ficha' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Não foi possível carregar a ficha de Kenji.');
  });
});

describe('histórico', () => {
  it('mostra data, sessão, quem, motivo, campos da ficha e técnicas, da mais recente para a mais antiga', async () => {
    const fetchFn = stubApi();
    renderPanel();
    fireEvent.click(within(await item('Hana')).getByRole('button', { name: 'Histórico' }));
    const history = await screen.findByRole('list', { name: 'Histórico de Hana' });
    const [recent, old] = within(history).getAllByRole('listitem', { name: undefined }).filter((li) => li.parentElement === history);
    expect(recent?.textContent).toContain('07/12/2026 · sessão 2 · Carla: Pontos da sessão 2');
    expect(within(recent as HTMLElement).getByRole('list', { name: 'Ficha alterada' }).textContent).toBe(
      'attributes.agility: 3 → 4aptitudes: Reflexos → Reflexos, Diligente',
    );
    expect(recent?.textContent).toContain('Técnicas acrescentadas: Raijin (Raio), nível 2');
    expect(recent?.textContent).toContain('Técnicas tiradas: Canhão');
    expect(old?.textContent).toBe('21/11/2026 · sem sessão · Alguém: AjusteTécnicas acrescentadas: técnica do livro, nível 3');
    expect(fetchFn).toHaveBeenCalledWith(`${BASE}/${HANA.id}/changes`, { headers: { Authorization: `Bearer ${TOKEN}` } });
  });

  it('o botão abre e fecha; sem mudanças, diz que não há', async () => {
    stubApi({ changes: { body: { changes: [] } } });
    renderPanel();
    const button = within(await item('Kenji')).getByRole('button', { name: 'Histórico' });
    fireEvent.click(button);
    expect(await screen.findByText('Nenhuma mudança registrada para Kenji.')).toBeTruthy();
    expect(button.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(button);
    expect(screen.queryByText('Nenhuma mudança registrada para Kenji.')).toBeNull();
  });

  it('avisa quando não consegue carregar', async () => {
    stubApi({ changes: { status: 500, body: {} } });
    renderPanel();
    fireEvent.click(within(await item('Kenji')).getByRole('button', { name: 'Histórico' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Não foi possível carregar o histórico de Kenji.');
  });

  it('mostra o conteúdo só como texto', async () => {
    const hostile = '<img src="https://evil.test/x.png">';
    stubApi({
      changes: {
        body: {
          changes: [{ ...CHANGE, reason: hostile, changedBy: hostile, sheetAfter: { name: hostile }, techniquesAdded: [{ name: hostile, customName: hostile, powerLevel: null }] }],
        },
      },
    });
    renderPanel();
    fireEvent.click(within(await item('Kenji')).getByRole('button', { name: 'Histórico' }));
    await screen.findByRole('list', { name: 'Histórico de Kenji' });
    expect(document.querySelector('img')).toBeNull();
  });
});

describe('sheetDiff e techniqueLabel', () => {
  it('compara campo a campo, com campos novos e campos que saíram', () => {
    expect(sheetDiff({ a: 1, b: { c: 2, d: 3 }, gone: true }, { a: 1, b: { c: 5, d: 3 }, novo: [1] })).toEqual([
      { path: 'b.c', before: 2, after: 5 },
      { path: 'novo', before: undefined, after: [1] },
      { path: 'gone', before: true, after: undefined },
    ]);
    expect(sheetDiff(null, { a: 1 })).toEqual([{ path: 'a', before: undefined, after: 1 }]);
    expect(sheetDiff({ a: [1, 2] }, { a: [1, 2] })).toEqual([]);
  });

  it('nomeia a técnica pelo nome personalizado, a entrada e o nível', () => {
    expect(techniqueLabel({ name: 'Canhão', customName: 'Kaminari Dama', powerLevel: 1 })).toBe('Kaminari Dama (Canhão), nível 1');
    expect(techniqueLabel({ name: 'Canhão', customName: null, powerLevel: null })).toBe('Canhão');
    expect(techniqueLabel({ name: null, customName: 'Raijin', powerLevel: null })).toBe('Raijin');
    expect(techniqueLabel({ name: null, customName: null, powerLevel: 2 })).toBe('técnica do livro, nível 2');
  });
});
