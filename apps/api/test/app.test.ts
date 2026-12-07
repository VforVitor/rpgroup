import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { HonoJsonWebKey } from 'hono/utils/jwt/jws';
import { createApp, type AppDeps } from '../src/app.ts';
import type { Campaign, CreateCampaign, ListCampaigns, ListRulesets } from '../src/campaigns.ts';
import { createOriginMatcher } from '../src/origins.ts';
import type { GetOwnProfile } from '../src/profiles.ts';
import type { RuleEntry, SearchRules } from '../src/rules.ts';
import { ISSUER, makeSigningKey, makeToken } from './helpers.ts';

const USER_ID = 'a0000000-0000-4000-8000-000000000001';
const WEB_ORIGIN = 'http://web.test';
const PREVIEW_ORIGIN = 'https://rpgroup-web-a1b2c3d4e-meu-time.vercel.app';
const COMMIT = '0123456789abcdef0123456789abcdef01234567';

let publicJwk: HonoJsonWebKey;
let privateJwk: HonoJsonWebKey;
let otherPrivateJwk: HonoJsonWebKey;

beforeAll(async () => {
  ({ publicJwk, privateJwk } = await makeSigningKey('key-1'));
  // Mesmo kid, chave diferente: simula um token forjado.
  ({ privateJwk: otherPrivateJwk } = await makeSigningKey('key-1'));
});

const CANHAO: RuleEntry = {
  id: 'e0000000-0000-4000-8000-000000000002',
  kind: 'effect',
  name: 'Canhão',
  source: 'Livro Básico, p. 95',
  sourcePath: 'Poderes > Ninpou (Arte Ninja) > Canhão',
  data: { level: 1 },
  body: 'Texto inventado.',
  techniques: [],
};

const NARUTO = { id: 'b0000000-0000-4000-8000-000000000001', name: 'Naruto Shinobi no Sho' };
const CAMPAIGN: Campaign = { id: 'c0000000-0000-4000-8000-000000000001', name: 'Campanha A', role: 'gm', ruleset: NARUTO.name };
const NEW_ID = 'c0000000-0000-4000-8000-000000000099';

type Overrides = {
  getOwnProfile?: GetOwnProfile;
  searchRules?: SearchRules;
  listRulesets?: ListRulesets;
  listCampaigns?: ListCampaigns;
  createCampaign?: CreateCampaign;
  isAllowedOrigin?: AppDeps['isAllowedOrigin'];
};

function setup(overrides: Overrides = {}) {
  const getOwnProfile = vi.fn(overrides.getOwnProfile ?? (() => Promise.resolve({ id: USER_ID, display_name: 'Ana' })));
  const searchRules = vi.fn(overrides.searchRules ?? (() => Promise.resolve([CANHAO])));
  const listRulesets = vi.fn(overrides.listRulesets ?? (() => Promise.resolve([NARUTO])));
  const listCampaigns = vi.fn(overrides.listCampaigns ?? (() => Promise.resolve([CAMPAIGN])));
  const createCampaign = vi.fn(overrides.createCampaign ?? (() => Promise.resolve({ id: NEW_ID })));
  const app = createApp({
    keys: () => Promise.resolve([publicJwk]),
    issuer: ISSUER,
    getOwnProfile,
    searchRules,
    listRulesets,
    listCampaigns,
    createCampaign,
    isAllowedOrigin: overrides.isAllowedOrigin ?? createOriginMatcher(WEB_ORIGIN),
    commit: COMMIT,
  });
  const get = (path: string, token?: string) =>
    app.request(path, token ? { headers: { Authorization: `Bearer ${token}` } } : {});
  const post = (path: string, body: string, token?: string) =>
    app.request(path, {
      method: 'POST',
      body,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    });
  return { app, get, post, getOwnProfile, searchRules, listRulesets, listCampaigns, createCampaign };
}

describe('GET /health', () => {
  it('responde sem autenticação, com o commit publicado', async () => {
    const res = await setup().get('/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok', commit: COMMIT });
  });
});

describe('GET /me', () => {
  it('devolve o perfil e consulta com o token do próprio usuário', async () => {
    const { get, getOwnProfile } = setup();
    const token = await makeToken(privateJwk);

    const res = await get('/me', token);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: USER_ID, displayName: 'Ana' });
    expect(getOwnProfile).toHaveBeenCalledWith({ id: USER_ID, accessToken: token });
  });

  it('devolve 404 quando o RLS não mostra o perfil', async () => {
    const { get } = setup({ getOwnProfile: () => Promise.resolve(null) });
    const res = await get('/me', await makeToken(privateJwk));
    expect(res.status).toBe(404);
  });

  it('devolve 500 genérico, sem detalhes, quando a consulta falha', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { get } = setup({ getOwnProfile: () => Promise.reject(new Error('banco fora do ar')) });

    const res = await get('/me', await makeToken(privateJwk));

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'internal_error' });
    error.mockRestore();
  });

  const rejected: [string, () => Promise<string | undefined>][] = [
    ['sem token', () => Promise.resolve(undefined)],
    ['token malformado', () => Promise.resolve('isto-nao-e-um-jwt')],
    ['assinatura de outra chave', () => makeToken(otherPrivateJwk)],
    ['token expirado', () => makeToken(privateJwk, { exp: Math.floor(Date.now() / 1000) - 60 })],
    ['outro emissor', () => makeToken(privateJwk, { iss: 'http://outro.test/auth/v1' })],
    ['outra audiência', () => makeToken(privateJwk, { aud: 'outra' })],
    ['papel anon', () => makeToken(privateJwk, { role: 'anon' })],
    ['papel service_role', () => makeToken(privateJwk, { role: 'service_role' })],
    ['sem sub', () => makeToken(privateJwk, { sub: undefined })],
  ];

  it.each(rejected)('recusa com 401: %s', async (_case, makeAuth) => {
    const { get, getOwnProfile } = setup();
    const res = await get('/me', await makeAuth());
    expect(res.status).toBe(401);
    expect(getOwnProfile).not.toHaveBeenCalled();
  });
});

describe('GET /rules/search', () => {
  it('busca com o token do próprio usuário e devolve os resultados', async () => {
    const { get, searchRules } = setup();
    const token = await makeToken(privateJwk);

    const res = await get('/rules/search?q=' + encodeURIComponent('  Canhão '), token);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ results: [CANHAO] });
    expect(searchRules).toHaveBeenCalledWith({ id: USER_ID, accessToken: token }, 'Canhão');
  });

  it('devolve lista vazia quando nada é encontrado', async () => {
    const { get } = setup({ searchRules: () => Promise.resolve([]) });
    const res = await get('/rules/search?q=nada', await makeToken(privateJwk));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ results: [] });
  });

  it.each([
    ['sem consulta', '/rules/search'],
    ['consulta vazia', '/rules/search?q='],
    ['só espaços', '/rules/search?q=%20%20%20'],
    ['mais de 100 caracteres', '/rules/search?q=' + 'a'.repeat(101)],
  ])('recusa com 400: %s', async (_case, path) => {
    const { get, searchRules } = setup();
    const res = await get(path, await makeToken(privateJwk));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid_query' });
    expect(searchRules).not.toHaveBeenCalled();
  });

  it('aceita exatamente 100 caracteres', async () => {
    const { get, searchRules } = setup();
    const res = await get('/rules/search?q=' + 'a'.repeat(100), await makeToken(privateJwk));
    expect(res.status).toBe(200);
    expect(searchRules).toHaveBeenCalledOnce();
  });

  it('exige login', async () => {
    const { get, searchRules } = setup();
    const res = await get('/rules/search?q=canhao');
    expect(res.status).toBe(401);
    expect(searchRules).not.toHaveBeenCalled();
  });

  it('devolve 500 genérico, sem a consulta nem detalhes, quando a busca falha', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { get } = setup({ searchRules: () => Promise.reject(new Error('Falha na busca de regras: 57014')) });

    const res = await get('/rules/search?q=consulta-reservada', await makeToken(privateJwk));

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'internal_error' });
    expect(JSON.stringify(error.mock.calls)).not.toContain('consulta-reservada');
    error.mockRestore();
  });
});

describe('GET /rulesets', () => {
  it('lista os sistemas com o token do próprio usuário', async () => {
    const { get, listRulesets } = setup();
    const token = await makeToken(privateJwk);
    const res = await get('/rulesets', token);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ rulesets: [NARUTO] });
    expect(listRulesets).toHaveBeenCalledWith({ id: USER_ID, accessToken: token });
  });

  it('exige login', async () => {
    const { get, listRulesets } = setup();
    expect((await get('/rulesets')).status).toBe(401);
    expect(listRulesets).not.toHaveBeenCalled();
  });
});

describe('GET /campaigns', () => {
  it('lista as campanhas do usuário com o token dele', async () => {
    const { get, listCampaigns } = setup();
    const token = await makeToken(privateJwk);
    const res = await get('/campaigns', token);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ campaigns: [CAMPAIGN] });
    expect(listCampaigns).toHaveBeenCalledWith({ id: USER_ID, accessToken: token });
  });

  it('exige login', async () => {
    const { get, listCampaigns } = setup();
    expect((await get('/campaigns')).status).toBe(401);
    expect(listCampaigns).not.toHaveBeenCalled();
  });
});

describe('POST /campaigns', () => {
  const body = (value: unknown) => JSON.stringify(value);

  it('cria a campanha com o token do usuário, o nome sem espaços nas pontas, e devolve 201', async () => {
    const { post, createCampaign } = setup();
    const token = await makeToken(privateJwk);

    const res = await post('/campaigns', body({ name: '  Konoha  ', rulesetId: NARUTO.id }), token);

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: NEW_ID });
    expect(createCampaign).toHaveBeenCalledWith({ id: USER_ID, accessToken: token }, { name: 'Konoha', rulesetId: NARUTO.id });
  });

  it('aceita exatamente 120 caracteres', async () => {
    const { post, createCampaign } = setup();
    const res = await post('/campaigns', body({ name: 'a'.repeat(120), rulesetId: NARUTO.id }), await makeToken(privateJwk));
    expect(res.status).toBe(201);
    expect(createCampaign).toHaveBeenCalledOnce();
  });

  it.each([
    ['JSON inválido', '{nome'],
    ['sem nome', body({ rulesetId: NARUTO.id })],
    ['nome só com espaços', body({ name: '   ', rulesetId: NARUTO.id })],
    ['nome com mais de 120 caracteres', body({ name: 'a'.repeat(121), rulesetId: NARUTO.id })],
    ['sistema que não é um uuid', body({ name: 'Konoha', rulesetId: 'naruto' })],
    ['campo a mais', body({ name: 'Konoha', rulesetId: NARUTO.id, role: 'player' })],
    ['lista em vez de objeto', body([{ name: 'Konoha', rulesetId: NARUTO.id }])],
  ])('recusa com 400: %s', async (_case, raw) => {
    const { post, createCampaign } = setup();
    const res = await post('/campaigns', raw, await makeToken(privateJwk));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid_body' });
    expect(createCampaign).not.toHaveBeenCalled();
  });

  it('recusa um corpo grande demais antes de ler', async () => {
    const { post, createCampaign } = setup();
    const res = await post('/campaigns', body({ name: 'a'.repeat(5000), rulesetId: NARUTO.id }), await makeToken(privateJwk));
    expect(res.status).toBe(413);
    expect(createCampaign).not.toHaveBeenCalled();
  });

  it('devolve 400 quando o sistema não existe', async () => {
    const { post } = setup({ createCampaign: () => Promise.resolve({ error: 'unknown_ruleset' }) });
    const res = await post('/campaigns', body({ name: 'Konoha', rulesetId: NARUTO.id }), await makeToken(privateJwk));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'unknown_ruleset' });
  });

  it('exige login', async () => {
    const { post, createCampaign } = setup();
    const res = await post('/campaigns', body({ name: 'Konoha', rulesetId: NARUTO.id }));
    expect(res.status).toBe(401);
    expect(createCampaign).not.toHaveBeenCalled();
  });

  it('devolve 500 genérico, sem o nome nem detalhes, quando a criação falha', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { post } = setup({ createCampaign: () => Promise.reject(new Error('Falha ao criar a campanha: 57014')) });

    const res = await post('/campaigns', body({ name: 'nome-reservado', rulesetId: NARUTO.id }), await makeToken(privateJwk));

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'internal_error' });
    expect(JSON.stringify(error.mock.calls)).not.toContain('nome-reservado');
    error.mockRestore();
  });
});

describe('rotas desconhecidas', () => {
  it('devolvem 404 em JSON', async () => {
    const res = await setup().get('/nao-existe');
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found' });
  });
});

describe('CORS', () => {
  const preflight = (origin: string, isAllowedOrigin = createOriginMatcher(WEB_ORIGIN)) =>
    setup({ isAllowedOrigin }).app.request('/me', {
      method: 'OPTIONS',
      headers: { Origin: origin, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization' },
    });

  it('libera o frontend, com o cabeçalho Authorization', async () => {
    const res = await preflight(WEB_ORIGIN);
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(WEB_ORIGIN);
    expect(res.headers.get('Access-Control-Allow-Headers')?.toLowerCase()).toContain('authorization');
    expect(res.headers.get('Access-Control-Allow-Credentials')).toBeNull();
  });

  it('libera POST com JSON, para criar campanhas', async () => {
    const res = await setup().app.request('/campaigns', {
      method: 'OPTIONS',
      headers: { Origin: WEB_ORIGIN, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type' },
    });
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(WEB_ORIGIN);
    expect(res.headers.get('Access-Control-Allow-Methods')).toContain('POST');
    expect(res.headers.get('Access-Control-Allow-Headers')?.toLowerCase()).toContain('content-type');
  });

  it('não libera outras origens', async () => {
    const res = await preflight('http://evil.test');
    expect(res.headers.get('Access-Control-Allow-Origin')).not.toBe('http://evil.test');
    expect(res.headers.get('Access-Control-Allow-Origin')).not.toBe('*');
  });

  it('marca a origem do frontend também nas respostas normais', async () => {
    const res = await setup().app.request('/health', { headers: { Origin: WEB_ORIGIN } });
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(WEB_ORIGIN);
  });

  it('libera um preview da Vercel só quando o staging configura os previews', async () => {
    const staging = createOriginMatcher(WEB_ORIGIN, { project: 'rpgroup-web', scope: 'meu-time' });

    const allowed = await preflight(PREVIEW_ORIGIN, staging);
    expect(allowed.headers.get('Access-Control-Allow-Origin')).toBe(PREVIEW_ORIGIN);

    const withoutPreviews = await preflight(PREVIEW_ORIGIN);
    expect(withoutPreviews.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('não libera um endereço parecido com o de preview', async () => {
    const staging = createOriginMatcher(WEB_ORIGIN, { project: 'rpgroup-web', scope: 'meu-time' });
    const res = await preflight('https://rpgroup-web-a1b2c3d4e-meu-time.vercel.app.evil.test', staging);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });
});
