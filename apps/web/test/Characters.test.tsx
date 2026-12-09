// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CharactersPanel } from '../src/Characters.tsx';
import { template } from './naruto-sns-xlsx-template.ts';
import { buildXlsx } from './xlsx-fixture.ts';

const API_URL = 'http://api.test';
const TOKEN = 'token-da-carla';
const CAMPAIGN_ID = 'c0000000-0000-4000-8000-00000000000a';
const BASE = `${API_URL}/campaigns/${CAMPAIGN_ID}/characters`;
const NEW_ID = 'd0000000-0000-4000-8000-000000000099';

const KENJI = {
  id: 'd0000000-0000-4000-8000-000000000001',
  name: 'Kenji',
  kind: 'pc',
  visibility: 'public',
  ownedByMe: true,
  techniques: [{ name: 'Canhão', customName: 'Kaminari Dama', powerLevel: 1 }],
};
const HANA = { id: 'd0000000-0000-4000-8000-000000000002', name: 'Hana', kind: 'pc', visibility: 'public', ownedByMe: false, techniques: [] };
const VILAO = { id: 'd0000000-0000-4000-8000-000000000003', name: 'Vilão', kind: 'npc', visibility: 'gm_only', ownedByMe: false, techniques: [] };

const CANHAO = {
  id: 'e0000000-0000-4000-8000-000000000002',
  kind: 'effect',
  name: 'Canhão',
  source: 'Livro Básico, p. 95',
  sourcePath: 'Poderes > Ninpou > Canhão',
  data: {},
  body: 'Texto.',
  techniques: [],
};

const RAIO = { ...CANHAO, id: 'e0000000-0000-4000-8000-000000000003', name: 'Raio', source: 'Livro Básico, p. 96' };
const SHEET = { campaignLevel: 4, attributes: { vigor: 1 } };
const REPORT = {
  computed: {
    vitality: 33,
    chakra: 19,
    initiative: 7,
    combat: { cc: 4, ccAcuidade: 8, cd: 8, esq: 4, lm: 2 },
    points: { attributes: { spent: 14, available: 14 }, skills: { spent: 8, available: 8 } },
  },
  divergences: [{ field: 'esq', label: 'Esquiva', written: 3, expected: 4, note: 'Reflexos: +1' }],
  violations: [],
  grantedReason: 'Depois da 1ª sessão',
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type Reply = { status?: number; body?: unknown };
type Routes = { lists?: unknown[][]; validate?: Reply; save?: Reply; search?: Reply; remove?: Reply };

/** API falsa. A lista de personagens muda a cada leitura, na ordem dada. */
function stubApi(routes: Routes = {}) {
  const lists = [...(routes.lists ?? [[KENJI, HANA]])];
  const respond = (reply: Reply) =>
    reply.body === undefined ? new Response(null, { status: reply.status ?? 204 }) : new Response(JSON.stringify(reply.body), { status: reply.status ?? 200 });
  const fetchFn = vi.fn<typeof fetch>((input, init) => {
    const url = input instanceof Request ? input.url : input.toString();
    const method = init?.method ?? 'GET';
    if (url === BASE && method === 'GET') return Promise.resolve(respond({ body: { characters: lists.length > 1 ? lists.shift() : lists[0] } }));
    if (url === `${BASE}/validate`) return Promise.resolve(respond(routes.validate ?? { body: { ok: true, report: REPORT } }));
    if (url === BASE && method === 'POST') return Promise.resolve(respond(routes.save ?? { status: 201, body: { id: NEW_ID } }));
    if (url.startsWith(`${API_URL}/rules/search`)) return Promise.resolve(respond(routes.search ?? { body: { results: [CANHAO] } }));
    if (url.startsWith(`${BASE}/`) && method === 'DELETE') return Promise.resolve(respond(routes.remove ?? { status: 204 }));
    return Promise.reject(new Error(`rota inesperada: ${method} ${url}`));
  });
  vi.stubGlobal('fetch', fetchFn);
  return fetchFn;
}

const posted = (fetchFn: ReturnType<typeof stubApi>, url: string) =>
  fetchFn.mock.calls.filter(([u, init]) => u === url && init?.method === 'POST').map(([, init]) => JSON.parse(init?.body as string) as unknown);

function renderPanel(isGm = false) {
  render(<CharactersPanel apiUrl={API_URL} accessToken={TOKEN} campaignId={CAMPAIGN_ID} campaignName="Campanha A" isGm={isGm} />);
}

const form = () => screen.getByRole('form', { name: 'Salvar personagem' });
const typeSheet = (text: string) => { fireEvent.change(within(form()).getByLabelText('Ficha (JSON)'), { target: { value: text } }); };
const typeName = (text: string) => { fireEvent.change(within(form()).getByLabelText('Nome do personagem'), { target: { value: text } }); };

describe('lista de personagens', () => {
  it('mostra cada personagem com as técnicas, e Excluir só nos do jogador', async () => {
    stubApi();
    renderPanel();
    const items = await screen.findAllByRole('listitem');
    expect(items[0]?.querySelector('.card-title')?.textContent).toBe('Kenji · PC');
    expect(items[0]?.querySelector('.meta')?.textContent).toBe('Kaminari Dama (Canhão), nível 1');
    expect(items.map((li) => within(li).queryByRole('button', { name: 'Excluir' }) !== null)).toEqual([true, false]);
  });

  it('mostra os números de destaque da ficha; sem ficha (ou com a API anterior), nada', async () => {
    const stats = [{ label: 'NC', value: 5 }, { label: 'Vitalidade', value: 44 }, { label: 'Chakra', value: 19 }, { label: 'Iniciativa', value: 8 }];
    stubApi({ lists: [[{ ...KENJI, stats }, { ...VILAO, stats: null }, { ...VILAO, id: 'd0000000-0000-4000-8000-000000000004', name: 'Antigo' }]] });
    renderPanel(true);
    const items = await screen.findAllByRole('listitem');
    expect(items.map((li) => li.querySelector('.stats')?.textContent ?? null)).toEqual(['NC 5Vitalidade 44Chakra 19Iniciativa 8', null, null]);
  });

  it('o mestre vê o NPC oculto marcado e pode excluir qualquer um', async () => {
    stubApi({ lists: [[KENJI, VILAO]] });
    renderPanel(true);
    const items = await screen.findAllByRole('listitem');
    expect(items[1]?.querySelector('.card-title')?.textContent).toBe('Vilão · NPC · oculto');
    expect(items.every((li) => within(li).queryByRole('button', { name: 'Excluir' }) !== null)).toBe(true);
  });

  it('exclui só depois de confirmar, e recarrega a lista', async () => {
    const fetchFn = stubApi({ lists: [[KENJI, HANA], [HANA]] });
    renderPanel();
    const [kenji] = await screen.findAllByRole('listitem');
    if (!kenji) throw new Error('sem Kenji');
    fireEvent.click(within(kenji).getByRole('button', { name: 'Excluir' }));
    expect(fetchFn.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false);
    fireEvent.click(within(kenji).getByRole('button', { name: 'Confirmar exclusão' }));

    await vi.waitFor(() => { expect(screen.queryByText('Kenji')).toBeNull(); });
    expect(fetchFn).toHaveBeenCalledWith(`${BASE}/${KENJI.id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${TOKEN}` } });
  });

  it('mostra os nomes só como texto', async () => {
    const hostile = '<img src="https://evil.test/x.png">';
    stubApi({ lists: [[{ ...KENJI, name: hostile, techniques: [{ name: hostile, customName: hostile, powerLevel: null }] }]] });
    renderPanel();
    await screen.findAllByRole('listitem');
    expect(document.querySelector('img')).toBeNull();
  });
});

describe('validar a ficha', () => {
  it('mostra os valores calculados, os pontos concedidos e as divergências', async () => {
    const fetchFn = stubApi();
    renderPanel();
    await screen.findAllByRole('listitem');
    typeSheet(JSON.stringify(SHEET));
    fireEvent.click(screen.getByRole('button', { name: 'Validar ficha' }));

    const report = await screen.findByRole('group', { name: 'Relatório da ficha' });
    expect(report.textContent).toContain('Vitalidade 33 · Chakra 19 · Iniciativa 7');
    expect(report.textContent).toContain('CC 4 (Acuidade 8) · CD 8 · ESQ 4 · LM 2');
    expect(report.textContent).toContain('Pontos: atributos 14/14 · perícias 8/8');
    expect(report.textContent).toContain('Pontos concedidos pelo mestre: Depois da 1ª sessão');
    expect(within(report).getByRole('list', { name: 'Divergências' }).textContent).toBe('Esquiva: 3 na ficha, deveria ser 4 (Reflexos: +1)');
    expect(posted(fetchFn, `${BASE}/validate`)).toEqual([SHEET]);
  });

  it('mostra as regras quebradas e os problemas de formato', async () => {
    stubApi({ validate: { body: { ok: true, report: { ...REPORT, divergences: [], violations: [{ rule: 'x', message: 'Acrobacia: 3 pontos gastos.' }] } } } });
    renderPanel();
    await screen.findAllByRole('listitem');
    typeSheet('{}');
    fireEvent.click(screen.getByRole('button', { name: 'Validar ficha' }));
    expect((await screen.findByRole('list', { name: 'Regras quebradas' })).textContent).toBe('Acrobacia: 3 pontos gastos.');

    cleanup();
    stubApi({ validate: { body: { ok: false, problems: ['attributes: obrigatório'] } } });
    renderPanel();
    await screen.findAllByRole('listitem');
    typeSheet('{}');
    fireEvent.click(screen.getByRole('button', { name: 'Validar ficha' }));
    expect((await screen.findByRole('list', { name: 'Problemas de formato' })).textContent).toBe('attributes: obrigatório');
  });

  it('avisa quando a ficha não é JSON, sem chamar a API, e apaga o relatório ao mudar a ficha', async () => {
    const fetchFn = stubApi();
    renderPanel();
    await screen.findAllByRole('listitem');
    fireEvent.click(screen.getByRole('button', { name: 'Validar ficha' }));
    expect(screen.getByRole('alert').textContent).toBe('A ficha não é um JSON válido.');
    typeSheet('{ não é json');
    fireEvent.click(screen.getByRole('button', { name: 'Validar ficha' }));
    expect(screen.getByRole('alert').textContent).toBe('A ficha não é um JSON válido.');
    expect(posted(fetchFn, `${BASE}/validate`)).toEqual([]);

    typeSheet(JSON.stringify(SHEET));
    fireEvent.click(screen.getByRole('button', { name: 'Validar ficha' }));
    await screen.findByRole('group', { name: 'Relatório da ficha' });
    typeSheet(JSON.stringify({ ...SHEET, campaignLevel: 5 }));
    expect(screen.queryByRole('group', { name: 'Relatório da ficha' })).toBeNull();
  });

  it('carrega a ficha de um arquivo', async () => {
    stubApi();
    renderPanel();
    await screen.findAllByRole('listitem');
    const file = new File([JSON.stringify(SHEET)], 'hikaru.json', { type: 'application/json' });
    fireEvent.change(within(form()).getByLabelText('Carregar ficha de um arquivo'), { target: { files: [file] } });
    await vi.waitFor(() => {
      expect(within(form()).getByLabelText<HTMLTextAreaElement>('Ficha (JSON)').value).toBe(JSON.stringify(SHEET));
    });
  });

  it('importa a planilha do Excel, valida na hora e leva os pontos concedidos para a ficha', async () => {
    const fetchFn = stubApi();
    renderPanel();
    await screen.findAllByRole('listitem');
    const xlsx = new File([buildXlsx(template())], 'hikaru.xlsx');
    fireEvent.change(within(form()).getByLabelText('Importar ficha do Excel (.xlsx)'), { target: { files: [xlsx] } });
    await screen.findByRole('group', { name: 'Relatório da ficha' });
    const imported = JSON.parse(within(form()).getByLabelText<HTMLTextAreaElement>('Ficha (JSON)').value) as Record<string, unknown>;
    expect(imported).toMatchObject({ campaignLevel: 5 });
    expect(posted(fetchFn, `${BASE}/validate`)).toEqual([imported]);

    fireEvent.change(within(form()).getByLabelText('De perícia'), { target: { value: '2' } });
    expect(JSON.parse(within(form()).getByLabelText<HTMLTextAreaElement>('Ficha (JSON)').value)).toMatchObject({ grantedPoints: { skills: 2 } });
    expect(screen.queryByRole('group', { name: 'Relatório da ficha' })).toBeNull();
  });
});

describe('salvar personagem', () => {
  it('salva o PC com a ficha e as técnicas escolhidas no livro, limpa o formulário e recarrega a lista', async () => {
    const fetchFn = stubApi({ lists: [[HANA], [HANA, { ...KENJI, name: 'Hikaru' }]] });
    renderPanel();
    await screen.findAllByRole('listitem');
    typeName('  Hikaru ');
    typeSheet(JSON.stringify(SHEET));
    fireEvent.change(within(form()).getByLabelText('Buscar técnica no livro'), { target: { value: 'canhao' } });
    fireEvent.click(within(form()).getByRole('button', { name: 'Buscar técnica' }));
    fireEvent.click(await within(form()).findByRole('button', { name: 'Adicionar' }));
    const picked = within(form()).getByRole('list', { name: 'Técnicas do personagem' });
    fireEvent.change(within(picked).getByLabelText('Nome personalizado'), { target: { value: ' Kaminari ' } });
    fireEvent.change(within(picked).getByLabelText('Nível do poder'), { target: { value: '2' } });
    fireEvent.click(within(form()).getByRole('button', { name: 'Salvar personagem' }));

    expect((await screen.findByRole('status')).textContent).toBe('Personagem “Hikaru” salvo.');
    expect(posted(fetchFn, BASE)).toEqual([
      { name: 'Hikaru', kind: 'pc', visibility: 'public', sheet: SHEET, techniques: [{ entryId: CANHAO.id, customName: 'Kaminari', powerLevel: 2 }] },
    ]);
    expect(fetchFn).toHaveBeenCalledWith(`${API_URL}/rules/search?q=canhao`, { headers: { Authorization: `Bearer ${TOKEN}` } });
    expect(within(form()).getByLabelText<HTMLInputElement>('Nome do personagem').value).toBe('');
    expect(within(form()).queryByRole('list', { name: 'Técnicas do personagem' })).toBeNull();
    expect(within(form()).queryByRole('list', { name: 'Entradas encontradas' })).toBeNull();
    expect(within(form()).getByLabelText<HTMLInputElement>('Buscar técnica no livro').value).toBe('');
    await screen.findByText('Hikaru');
  });

  it('técnica sem nome personalizado nem nível vai só com a entrada; uma técnica removida não vai', async () => {
    const fetchFn = stubApi({ search: { body: { results: [CANHAO, RAIO] } } });
    renderPanel();
    await screen.findAllByRole('listitem');
    typeName('Hikaru');
    typeSheet(JSON.stringify(SHEET));
    fireEvent.change(within(form()).getByLabelText('Buscar técnica no livro'), { target: { value: 'canhao' } });
    fireEvent.keyDown(within(form()).getByLabelText('Buscar técnica no livro'), { key: 'Enter' });
    const [addCanhao, addRaio] = await within(form()).findAllByRole('button', { name: 'Adicionar' });
    fireEvent.click(addCanhao as HTMLElement);
    fireEvent.click(addRaio as HTMLElement);
    fireEvent.click(within(within(form()).getByRole('list', { name: 'Técnicas do personagem' })).getAllByRole('button', { name: 'Remover' })[0] as HTMLElement);
    fireEvent.click(within(form()).getByRole('button', { name: 'Salvar personagem' }));
    await screen.findByRole('status');
    expect(posted(fetchFn, BASE)).toEqual([{ name: 'Hikaru', kind: 'pc', visibility: 'public', sheet: SHEET, techniques: [{ entryId: RAIO.id }] }]);
  });

  it('o mestre salva um NPC oculto, sem ficha; o jogador nem vê a opção de NPC', async () => {
    const fetchFn = stubApi();
    renderPanel(true);
    await screen.findAllByRole('listitem');
    typeName('Vilão');
    fireEvent.change(within(form()).getByLabelText('Tipo'), { target: { value: 'npc' } });
    fireEvent.click(within(form()).getByLabelText('Oculto dos jogadores'));
    fireEvent.click(within(form()).getByRole('button', { name: 'Salvar personagem' }));
    await screen.findByRole('status');
    expect(posted(fetchFn, BASE)).toEqual([{ name: 'Vilão', kind: 'npc', visibility: 'gm_only', techniques: [] }]);

    cleanup();
    stubApi();
    renderPanel(false);
    await screen.findAllByRole('listitem');
    expect(within(form()).queryByLabelText('Tipo')).toBeNull();
  });

  it('com regra quebrada, não salva e mostra quais regras', async () => {
    stubApi({ save: { status: 422, body: { error: 'rules_broken', violations: [{ rule: 'points.attributes', message: '15 pontos gastos em atributos; o NC 4 dá 12.' }] } } });
    renderPanel();
    await screen.findAllByRole('listitem');
    typeName('Hikaru');
    typeSheet(JSON.stringify(SHEET));
    fireEvent.click(within(form()).getByRole('button', { name: 'Salvar personagem' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('A ficha quebra regras de criação e não foi salva:15 pontos gastos em atributos; o NC 4 dá 12.');
    expect(within(form()).getByLabelText<HTMLInputElement>('Nome do personagem').value).toBe('Hikaru');
  });

  it.each([
    [{ status: 400, body: { error: 'invalid_technique' } }, 'Uma das técnicas não é do sistema desta campanha.'],
    [{ status: 403, body: { error: 'forbidden' } }, 'Você não pode salvar este personagem nesta campanha.'],
    [{ status: 400, body: { error: 'invalid_sheet', problems: ['x'] } }, 'A ficha está fora do formato. Valide a ficha para ver os problemas.'],
    [{ status: 500, body: { error: 'internal_error' } }, 'Não foi possível salvar agora. Tente de novo.'],
  ])('explica por que não salvou: %j', async (reply, message) => {
    stubApi({ save: reply });
    renderPanel();
    await screen.findAllByRole('listitem');
    typeName('Hikaru');
    typeSheet(JSON.stringify(SHEET));
    fireEvent.click(within(form()).getByRole('button', { name: 'Salvar personagem' }));
    expect((await screen.findByRole('alert')).textContent).toBe(message);
  });

  it('não salva sem nome nem com a ficha que não é JSON', async () => {
    const fetchFn = stubApi();
    renderPanel();
    await screen.findAllByRole('listitem');
    fireEvent.submit(form());
    typeName('Hikaru');
    typeSheet('{ não é json');
    fireEvent.click(within(form()).getByRole('button', { name: 'Salvar personagem' }));
    expect(screen.getByRole('alert').textContent).toBe('A ficha não é um JSON válido.');
    expect(posted(fetchFn, BASE)).toEqual([]);
  });
});
