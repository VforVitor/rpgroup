import { describe, expect, it, vi } from 'vitest';
import { ApiError, createRuling, deleteRuling, fetchRulings, deleteEvent, fetchRecord, resolveSuggestion, updateEvent, updateSummary, applyChange, createNote, deleteNote, extractNote, fetchNotes, fetchChanges, fetchCharacter, saveCharacter, validateSheet, fetchCharacters, createCampaign, createInvite, fetchCampaigns, fetchInvites, fetchMe, fetchRulesets, joinCampaign, revokeInvite, searchRules } from '../src/api.ts';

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

    // Sem decisões do mestre na resposta, a entrada vem com a lista vazia.
    await expect(searchRules('http://api.test', 'token-123', 'canhão & raio?', fetchFn)).resolves.toEqual([{ ...CANHAO, rulings: [] }]);
    const ruling = { campaign: 'Campanha A', question: 'Atravessa?', ruling: 'Sim.' };
    await expect(searchRules('http://api.test', 't', 'x', fakeFetch(200, { results: [{ ...CANHAO, rulings: [ruling] }] }))).resolves.toEqual([{ ...CANHAO, rulings: [ruling] }]);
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

describe('mudanças de personagem', () => {
  const CAMPAIGN_ID = 'c0000000-0000-4000-8000-00000000000a';
  const CHARACTER_ID = 'd0000000-0000-4000-8000-000000000001';
  const DETAILS = { id: CHARACTER_ID, name: 'Kenji', kind: 'pc', visibility: 'public', ownedByMe: true, sheet: null, techniques: [] };

  it('fetchCharacter lê o personagem de dentro de "character"', async () => {
    const fetchFn = fakeFetch(200, { character: DETAILS });
    await expect(fetchCharacter('http://api.test', 't', CAMPAIGN_ID, CHARACTER_ID, fetchFn)).resolves.toEqual(DETAILS);
    expect(fetchFn).toHaveBeenCalledWith(`http://api.test/campaigns/${CAMPAIGN_ID}/characters/${CHARACTER_ID}`, { headers: { Authorization: 'Bearer t' } });
    await expect(fetchCharacter('http://api.test', 't', CAMPAIGN_ID, CHARACTER_ID, fakeFetch(200, DETAILS))).rejects.toThrow();
    await expect(fetchCharacter('http://api.test', 't', CAMPAIGN_ID, CHARACTER_ID, fakeFetch(404, {}))).rejects.toMatchObject({ status: 404 });
  });

  it('fetchChanges escapa os ids na URL e rejeita respostas fora do formato', async () => {
    const fetchFn = fakeFetch(200, { changes: [] });
    await expect(fetchChanges('http://api.test', 't', 'a/b', 'c?d', fetchFn)).resolves.toEqual([]);
    expect(fetchFn).toHaveBeenCalledWith('http://api.test/campaigns/a%2Fb/characters/c%3Fd/changes', { headers: { Authorization: 'Bearer t' } });
    await expect(fetchChanges('http://api.test', 't', CAMPAIGN_ID, CHARACTER_ID, fakeFetch(200, { changes: [{ id: 'x' }] }))).rejects.toThrow();
    await expect(fetchChanges('http://api.test', 't', CAMPAIGN_ID, CHARACTER_ID, fakeFetch(500, {}))).rejects.toMatchObject({ status: 500 });
  });

  it('applyChange envia a mudança e devolve o id, o motivo da recusa, ou "failed"', async () => {
    const change = { sessionId: null, reason: 'Motivo', addTechniques: [], removeTechniqueIds: [CHARACTER_ID] };
    const created = fakeFetch(201, { id: CHARACTER_ID });
    await expect(applyChange('http://api.test', 't', CAMPAIGN_ID, CHARACTER_ID, change, created)).resolves.toEqual({ id: CHARACTER_ID });
    expect(created).toHaveBeenCalledWith(`http://api.test/campaigns/${CAMPAIGN_ID}/characters/${CHARACTER_ID}/changes`, {
      method: 'POST',
      headers: { Authorization: 'Bearer t', 'Content-Type': 'application/json' },
      body: JSON.stringify(change),
    });
    await expect(applyChange('http://api.test', 't', CAMPAIGN_ID, CHARACTER_ID, change, fakeFetch(400, { error: 'invalid_session' }))).resolves.toEqual({ error: 'invalid_session' });
    await expect(applyChange('http://api.test', 't', CAMPAIGN_ID, CHARACTER_ID, change, fakeFetch(400, { error: 'invalid_sheet', problems: ['p'] })))
      .resolves.toEqual({ error: 'invalid_sheet', problems: ['p'] });
    await expect(applyChange('http://api.test', 't', CAMPAIGN_ID, CHARACTER_ID, change, fakeFetch(400, { error: 'invalid_body' }))).resolves.toEqual({ error: 'failed' });
    const notJson = vi.fn<typeof fetch>(() => Promise.resolve(new Response('oops', { status: 502 })));
    await expect(applyChange('http://api.test', 't', CAMPAIGN_ID, CHARACTER_ID, change, notJson)).resolves.toEqual({ error: 'failed' });
    await expect(applyChange('http://api.test', 't', CAMPAIGN_ID, CHARACTER_ID, change, fakeFetch(201, { id: 'x' }))).rejects.toThrow();
  });
});

describe('anotações de sessão', () => {
  const CAMPAIGN_ID = 'c0000000-0000-4000-8000-00000000000a';
  const SESSION_ID = 'f1000000-0000-4000-8000-000000000002';
  const NOTE = { id: 'd4000000-0000-4000-8000-000000000001', content: 'Oi', createdAt: '2026-12-08T12:00:00+00:00', author: 'Carla', mine: true };

  it('fetchNotes escapa os ids, envia o JWT e rejeita respostas fora do formato', async () => {
    const fetchFn = fakeFetch(200, { notes: [NOTE] });
    await expect(fetchNotes('http://api.test', 't', 'a/b', 'c?d', fetchFn)).resolves.toEqual([NOTE]);
    expect(fetchFn).toHaveBeenCalledWith('http://api.test/campaigns/a%2Fb/sessions/c%3Fd/notes', { headers: { Authorization: 'Bearer t' } });
    await expect(fetchNotes('http://api.test', 't', CAMPAIGN_ID, SESSION_ID, fakeFetch(200, { notes: [{ id: 'x' }] }))).rejects.toThrow();
    await expect(fetchNotes('http://api.test', 't', CAMPAIGN_ID, SESSION_ID, fakeFetch(500, {}))).rejects.toMatchObject({ status: 500 });
  });

  it('createNote envia o texto e devolve o id, ou o motivo da recusa', async () => {
    const created = fakeFetch(201, { id: NOTE.id });
    await expect(createNote('http://api.test', 't', CAMPAIGN_ID, SESSION_ID, 'Oi', created)).resolves.toEqual({ id: NOTE.id });
    expect(created).toHaveBeenCalledWith(`http://api.test/campaigns/${CAMPAIGN_ID}/sessions/${SESSION_ID}/notes`, {
      method: 'POST',
      headers: { Authorization: 'Bearer t', 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'Oi' }),
    });
    await expect(createNote('http://api.test', 't', CAMPAIGN_ID, SESSION_ID, 'Oi', fakeFetch(403, {}))).resolves.toEqual({ error: 'forbidden' });
    await expect(createNote('http://api.test', 't', CAMPAIGN_ID, SESSION_ID, 'Oi', fakeFetch(404, {}))).resolves.toEqual({ error: 'not_found' });
    await expect(createNote('http://api.test', 't', CAMPAIGN_ID, SESSION_ID, 'Oi', fakeFetch(400, {}))).resolves.toEqual({ error: 'failed' });
    await expect(createNote('http://api.test', 't', CAMPAIGN_ID, SESSION_ID, 'Oi', fakeFetch(201, { id: 'x' }))).rejects.toThrow();
  });

  it('deleteNote escapa os ids e lança ApiError quando a API recusa', async () => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(new Response(null, { status: 204 })));
    await deleteNote('http://api.test', 't', 'a/b', 'c?d', fetchFn);
    expect(fetchFn).toHaveBeenCalledWith('http://api.test/campaigns/a%2Fb/notes/c%3Fd', { method: 'DELETE', headers: { Authorization: 'Bearer t' } });
    await expect(deleteNote('http://api.test', 't', CAMPAIGN_ID, NOTE.id, fakeFetch(404, {}))).rejects.toBeInstanceOf(ApiError);
  });
});

describe('extractNote', () => {
  const EVENT = { id: 'd5000000-0000-4000-8000-000000000001', description: 'Luta', participants: ['Kenji'], suggestedNames: ['Itachi'] };

  it('envia o JWT, escapa os ids e devolve as propostas', async () => {
    const fetchFn = fakeFetch(201, { summary: 'created', events: [EVENT] });
    await expect(extractNote('http://api.test', 't', 'a/b', 'c?d', fetchFn)).resolves.toEqual({ summary: 'created', events: [EVENT] });
    expect(fetchFn).toHaveBeenCalledWith('http://api.test/campaigns/a%2Fb/notes/c%3Fd/extract', { method: 'POST', headers: { Authorization: 'Bearer t' } });
  });

  it('devolve o motivo conhecido, ou "failed"; rejeita sucesso fora do formato', async () => {
    await expect(extractNote('http://api.test', 't', 'c', 'n', fakeFetch(429, { error: 'provider_limit' }))).resolves.toEqual({ error: 'provider_limit' });
    await expect(extractNote('http://api.test', 't', 'c', 'n', fakeFetch(500, { error: 'internal_error' }))).resolves.toEqual({ error: 'failed' });
    const notJson = vi.fn<typeof fetch>(() => Promise.resolve(new Response('oops', { status: 502 })));
    await expect(extractNote('http://api.test', 't', 'c', 'n', notJson)).resolves.toEqual({ error: 'failed' });
    await expect(extractNote('http://api.test', 't', 'c', 'n', fakeFetch(201, { summary: 'publicado', events: [] }))).rejects.toThrow();
  });
});

describe('fila de aprovação', () => {
  const CAMPAIGN_ID = 'c0000000-0000-4000-8000-00000000000a';
  const EVENT_ID = 'd5000000-0000-4000-8000-000000000001';
  const noContent = () => vi.fn<typeof fetch>(() => Promise.resolve(new Response(null, { status: 204 })));

  it('fetchRecord escapa os ids e rejeita respostas fora do formato', async () => {
    const fetchFn = fakeFetch(200, { summary: null, events: [] });
    await expect(fetchRecord('http://api.test', 't', 'a/b', 'c?d', fetchFn)).resolves.toEqual({ summary: null, events: [] });
    expect(fetchFn).toHaveBeenCalledWith('http://api.test/campaigns/a%2Fb/sessions/c%3Fd/record', { headers: { Authorization: 'Bearer t' } });
    await expect(fetchRecord('http://api.test', 't', CAMPAIGN_ID, 's', fakeFetch(200, { summary: null, events: [{ id: 'x' }] }))).rejects.toThrow();
  });

  it('as mudanças com corpo mandam JSON; as sem corpo, só o JWT', async () => {
    const patch = noContent();
    await updateEvent('http://api.test', 't', CAMPAIGN_ID, EVENT_ID, { status: 'approved' }, patch);
    expect(patch).toHaveBeenCalledWith(`http://api.test/campaigns/${CAMPAIGN_ID}/events/${EVENT_ID}`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer t', 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'approved' }),
    });
    const del = noContent();
    await deleteEvent('http://api.test', 't', 'a/b', 'c?d', del);
    expect(del).toHaveBeenCalledWith('http://api.test/campaigns/a%2Fb/events/c%3Fd', { method: 'DELETE', headers: { Authorization: 'Bearer t' } });
    const resolve = noContent();
    await resolveSuggestion('http://api.test', 't', CAMPAIGN_ID, EVENT_ID, 'Itachi', null, resolve);
    expect(resolve.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({ name: 'Itachi', characterId: null }));
  });

  it('lançam ApiError quando a API recusa', async () => {
    await expect(updateSummary('http://api.test', 't', CAMPAIGN_ID, 's', { status: 'approved' }, fakeFetch(404, {}))).rejects.toBeInstanceOf(ApiError);
  });
});

describe('decisões do mestre', () => {
  const RULING = {
    id: 'd6000000-0000-4000-8000-000000000001', question: 'Q', ruling: 'R', entry: null, sessionNumber: null, createdBy: null, createdAt: '2026-12-09T12:00:00+00:00',
  };

  it('fetchRulings escapa o id e rejeita respostas fora do formato', async () => {
    const fetchFn = fakeFetch(200, { rulings: [RULING] });
    await expect(fetchRulings('http://api.test', 't', 'a/b', fetchFn)).resolves.toEqual([RULING]);
    expect(fetchFn).toHaveBeenCalledWith('http://api.test/campaigns/a%2Fb/rulings', { headers: { Authorization: 'Bearer t' } });
    await expect(fetchRulings('http://api.test', 't', 'c', fakeFetch(200, { rulings: [{ id: 'x' }] }))).rejects.toThrow();
    await expect(fetchRulings('http://api.test', 't', 'c', fakeFetch(500, {}))).rejects.toBeInstanceOf(ApiError);
  });

  it('createRuling envia o JSON e devolve o id ou o motivo da recusa', async () => {
    const input = { question: 'Q', ruling: 'R', entryId: null, sessionId: null };
    const created = fakeFetch(201, { id: RULING.id });
    await expect(createRuling('http://api.test', 't', 'c', input, created)).resolves.toEqual({ id: RULING.id });
    expect(created).toHaveBeenCalledWith('http://api.test/campaigns/c/rulings', {
      method: 'POST',
      headers: { Authorization: 'Bearer t', 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    await expect(createRuling('http://api.test', 't', 'c', input, fakeFetch(403, { error: 'forbidden' }))).resolves.toEqual({ error: 'forbidden' });
    await expect(createRuling('http://api.test', 't', 'c', input, fakeFetch(400, { error: 'invalid_reference' }))).resolves.toEqual({ error: 'invalid_reference' });
    await expect(createRuling('http://api.test', 't', 'c', input, fakeFetch(400, { error: 'invalid_body' }))).resolves.toEqual({ error: 'failed' });
    const notJson = vi.fn<typeof fetch>(() => Promise.resolve(new Response('oops', { status: 502 })));
    await expect(createRuling('http://api.test', 't', 'c', input, notJson)).resolves.toEqual({ error: 'failed' });
  });

  it('deleteRuling escapa os ids e lança ApiError quando a API recusa', async () => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(new Response(null, { status: 204 })));
    await deleteRuling('http://api.test', 't', 'a/b', 'c?d', fetchFn);
    expect(fetchFn).toHaveBeenCalledWith('http://api.test/campaigns/a%2Fb/rulings/c%3Fd', { method: 'DELETE', headers: { Authorization: 'Bearer t' } });
    await expect(deleteRuling('http://api.test', 't', 'c', 'r', fakeFetch(404, {}))).rejects.toBeInstanceOf(ApiError);
  });
});
