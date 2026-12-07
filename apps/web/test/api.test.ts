import { describe, expect, it, vi } from 'vitest';
import { ApiError, saveCharacter, validateSheet, fetchCharacters, createCampaign, createInvite, fetchCampaigns, fetchInvites, fetchMe, fetchRulesets, joinCampaign, revokeInvite, searchRules } from '../src/api.ts';

const ME = { id: 'a0000000-0000-4000-8000-000000000001', displayName: 'Ana' };

function fakeFetch(status: number, body: unknown) {
  return vi.fn<typeof fetch>(() => Promise.resolve(new Response(JSON.stringify(body), { status })));
}

describe('fetchMe', () => {
  it('envia o JWT do usuário e devolve o perfil', async () => {
    const fetchFn = fakeFetch(200, ME);

    await expect(fetchMe('http://api.test', 'token-123', fetchFn)).resolves.toEqual(ME);
    expect(fetchFn).toHaveBeenCalledWith('http://api.test/me', {
      headers: { Authorization: 'Bearer token-123' },
    });
  });

  it('lança ApiError com o status quando a API recusa', async () => {
    const promise = fetchMe('http://api.test', 'token', fakeFetch(401, { error: 'unauthorized' }));
    await expect(promise).rejects.toBeInstanceOf(ApiError);
    await expect(fetchMe('http://api.test', 'token', fakeFetch(401, {}))).rejects.toMatchObject({ status: 401 });
  });

  it('rejeita uma resposta fora do formato esperado', async () => {
    await expect(fetchMe('http://api.test', 'token', fakeFetch(200, { id: 'x' }))).rejects.toThrow();
  });
});

const CANHAO = {
  id: 'e0000000-0000-4000-8000-000000000002',
  kind: 'effect',
  name: 'Canhão',
  source: 'Livro Básico, p. 95',
  sourcePath: 'Poderes > Ninpou (Arte Ninja) > Canhão',
  data: { level: 1 },
  body: 'Texto inventado.',
  techniques: [],
};

describe('searchRules', () => {
  it('envia o JWT e a consulta escapada, e devolve os resultados', async () => {
    const fetchFn = fakeFetch(200, { results: [CANHAO] });

    await expect(searchRules('http://api.test', 'token-123', 'canhão & raio?', fetchFn)).resolves.toEqual([CANHAO]);
    expect(fetchFn).toHaveBeenCalledWith('http://api.test/rules/search?q=canh%C3%A3o%20%26%20raio%3F', {
      headers: { Authorization: 'Bearer token-123' },
    });
  });

  it('lança ApiError com o status quando a API recusa', async () => {
    await expect(searchRules('http://api.test', 'token', 'x', fakeFetch(400, { error: 'invalid_query' }))).rejects.toMatchObject({
      status: 400,
    });
  });

  it('rejeita uma resposta fora do formato esperado', async () => {
    await expect(searchRules('http://api.test', 'token', 'x', fakeFetch(200, { results: [{ name: 'x' }] }))).rejects.toThrow();
    await expect(searchRules('http://api.test', 'token', 'x', fakeFetch(200, [CANHAO]))).rejects.toThrow();
  });
});

const NARUTO = { id: 'b0000000-0000-4000-8000-000000000001', name: 'Naruto Shinobi no Sho' };
const CAMPAIGN = { id: 'c0000000-0000-4000-8000-00000000000a', name: 'Campanha A', role: 'gm', ruleset: NARUTO.name };

describe('fetchRulesets e fetchCampaigns', () => {
  it('enviam o JWT e devolvem as listas', async () => {
    const rulesetsFetch = fakeFetch(200, { rulesets: [NARUTO] });
    await expect(fetchRulesets('http://api.test', 'token-123', rulesetsFetch)).resolves.toEqual([NARUTO]);
    expect(rulesetsFetch).toHaveBeenCalledWith('http://api.test/rulesets', { headers: { Authorization: 'Bearer token-123' } });

    const campaignsFetch = fakeFetch(200, { campaigns: [CAMPAIGN] });
    await expect(fetchCampaigns('http://api.test', 'token-123', campaignsFetch)).resolves.toEqual([CAMPAIGN]);
    expect(campaignsFetch).toHaveBeenCalledWith('http://api.test/campaigns', { headers: { Authorization: 'Bearer token-123' } });
  });

  it('lançam ApiError quando a API recusa e rejeitam respostas fora do formato', async () => {
    await expect(fetchRulesets('http://api.test', 'token', fakeFetch(401, {}))).rejects.toMatchObject({ status: 401 });
    await expect(fetchCampaigns('http://api.test', 'token', fakeFetch(500, {}))).rejects.toBeInstanceOf(ApiError);
    await expect(fetchCampaigns('http://api.test', 'token', fakeFetch(200, { campaigns: [{ ...CAMPAIGN, role: 'admin' }] }))).rejects.toThrow();
  });
});

describe('createCampaign', () => {
  it('envia o JWT e o corpo em JSON, e devolve o id criado', async () => {
    const id = 'c0000000-0000-4000-8000-000000000099';
    const fetchFn = fakeFetch(201, { id });

    await expect(createCampaign('http://api.test', 'token-123', { name: 'Konoha', rulesetId: NARUTO.id }, fetchFn)).resolves.toBe(id);
    expect(fetchFn).toHaveBeenCalledWith('http://api.test/campaigns', {
      method: 'POST',
      headers: { Authorization: 'Bearer token-123', 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Konoha', rulesetId: NARUTO.id }),
    });
  });

  it('lança ApiError quando a API recusa', async () => {
    const promise = createCampaign('http://api.test', 'token', { name: 'x', rulesetId: NARUTO.id }, fakeFetch(400, { error: 'invalid_body' }));
    await expect(promise).rejects.toMatchObject({ status: 400 });
  });
});

describe('convites', () => {
  const CAMPAIGN_ID = 'c0000000-0000-4000-8000-00000000000a';

  it('rejeitam respostas fora do formato', async () => {
    await expect(createInvite('http://api.test', 't', CAMPAIGN_ID, fakeFetch(201, { id: CAMPAIGN_ID, code: 'curto', expiresAt: 'x' }))).rejects.toThrow();
    await expect(fetchInvites('http://api.test', 't', CAMPAIGN_ID, fakeFetch(200, { invites: [{ id: 'x' }] }))).rejects.toThrow();
    await expect(joinCampaign('http://api.test', 't', 'abc', fakeFetch(200, { campaignId: 'x' }))).rejects.toThrow();
  });

  it('lançam ApiError com o status quando a API recusa', async () => {
    await expect(createInvite('http://api.test', 't', CAMPAIGN_ID, fakeFetch(403, {}))).rejects.toMatchObject({ status: 403 });
    await expect(revokeInvite('http://api.test', 't', CAMPAIGN_ID, CAMPAIGN_ID, fakeFetch(404, {}))).rejects.toBeInstanceOf(ApiError);
    await expect(joinCampaign('http://api.test', 't', 'abc', fakeFetch(400, {}))).rejects.toMatchObject({ status: 400 });
  });

  it('escapam os ids na URL', async () => {
    const fetchFn = fakeFetch(200, { invites: [] });
    await fetchInvites('http://api.test', 't', '../me?x=1', fetchFn);
    expect(fetchFn).toHaveBeenCalledWith('http://api.test/campaigns/..%2Fme%3Fx%3D1/invites', { headers: { Authorization: 'Bearer t' } });
  });
});

describe('personagens', () => {
  const CAMPAIGN_ID = 'c0000000-0000-4000-8000-00000000000a';

  it('saveCharacter devolve o motivo da recusa, ou "failed" quando a resposta não é conhecida', async () => {
    const character = { name: 'X', kind: 'pc' as const, visibility: 'public' as const, techniques: [] };
    await expect(saveCharacter('http://api.test', 't', CAMPAIGN_ID, character, fakeFetch(422, { error: 'rules_broken', violations: [{ rule: 'r', message: 'm' }] })))
      .resolves.toEqual({ error: 'rules_broken', violations: [{ rule: 'r', message: 'm' }] });
    await expect(saveCharacter('http://api.test', 't', CAMPAIGN_ID, character, fakeFetch(500, { error: 'internal_error' }))).resolves.toEqual({ error: 'failed' });
    const notJson = vi.fn<typeof fetch>(() => Promise.resolve(new Response('oops', { status: 502 })));
    await expect(saveCharacter('http://api.test', 't', CAMPAIGN_ID, character, notJson)).resolves.toEqual({ error: 'failed' });
    await expect(saveCharacter('http://api.test', 't', CAMPAIGN_ID, character, fakeFetch(201, { id: 'x' }))).rejects.toThrow();
  });

  it('rejeitam respostas fora do formato e recusas', async () => {
    await expect(validateSheet('http://api.test', 't', CAMPAIGN_ID, {}, fakeFetch(200, { ok: true }))).rejects.toThrow();
    await expect(validateSheet('http://api.test', 't', CAMPAIGN_ID, {}, fakeFetch(404, {}))).rejects.toMatchObject({ status: 404 });
    await expect(fetchCharacters('http://api.test', 't', CAMPAIGN_ID, fakeFetch(200, { characters: [{ id: 'x' }] }))).rejects.toThrow();
  });
});
