/**
 * Decisões do mestre contra o Supabase local (npx supabase start + db reset), com o seed: login real
 * e RLS real (ADR-35). As decisões criadas aqui têm um texto único e são apagadas no fim.
 */
import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseEnv } from '../src/env.ts';
import { createAppFromEnv, depsFromEnv } from '../src/from-env.ts';
import type { Ruling } from '../src/rulings.ts';

const env = parseEnv({ WEB_ORIGIN: 'http://localhost:5173', ...process.env });
const app = createAppFromEnv(env);

async function login(email: string) {
  const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
  const { data, error } = await supabase.auth.signInWithPassword({ email, password: 'senha-de-teste' });
  if (error) throw new Error(`Login do usuário de teste falhou: ${error.message}`);
  return data.session.access_token;
}

const call = (method: string, path: string, token: string, body?: unknown) =>
  app.request(path, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

// Do seed: Campanha A (Ana mestre; Bruno e Carla jogadores) e Campanha B (Bruno mestre, Ana
// jogadora), as duas do Naruto. O efeito Canhão é do Livro Básico. Davi não participa de nada.
const A = '/campaigns/c0000000-0000-4000-8000-00000000000a';
const B = '/campaigns/c0000000-0000-4000-8000-00000000000b';
const CANHAO = 'e0000000-0000-4000-8000-000000000002';
const TAG = String(Date.now());

let ana: string;
let bruno: string;
let carla: string;
let davi: string;
let rulingA = '';
let rulingB = '';
let rulingA2 = '';

type Search = { results: { id: string; rulings: { campaign: string; question: string; ruling: string }[] }[] };
const canhaoRulings = async (token: string) => {
  const { results } = (await (await call('GET', `/rules/search?q=${encodeURIComponent('Canhão')}`, token)).json()) as Search;
  return (results.find((r) => r.id === CANHAO)?.rulings ?? []).filter((r) => r.question.endsWith(TAG));
};

async function sessionOf(base: string, token: string, number: number) {
  const { sessions } = (await (await call('GET', `${base}/sessions`, token)).json()) as { sessions: { id: string; number: number }[] };
  const found = sessions.find((s) => s.number === number);
  if (!found) throw new Error(`Sessão ${String(number)} do seed não encontrada`);
  return found.id;
}

beforeAll(async () => {
  [ana, bruno, carla, davi] = await Promise.all([
    login('ana@rpgroup.test'),
    login('bruno@rpgroup.test'),
    login('carla@rpgroup.test'),
    login('davi@rpgroup.test'),
  ]);
});

afterAll(async () => {
  if (rulingA) await call('DELETE', `${A}/rulings/${rulingA}`, ana);
  if (rulingB) await call('DELETE', `${B}/rulings/${rulingB}`, bruno);
  if (rulingA2) await call('DELETE', `${A}/rulings/${rulingA2}`, ana);
});

describe('decisões do mestre com o Supabase local', () => {
  it('a mestre cadastra uma decisão ligada ao Canhão e à sessão 2; os jogadores a leem', async () => {
    const session2 = await sessionOf(A, ana, 2);
    const res = await call('POST', `${A}/rulings`, ana, { question: `Canhão atravessa parede? ${TAG}`, ruling: 'Sim, paredes finas.', entryId: CANHAO, sessionId: session2 });
    expect(res.status).toBe(201);
    rulingA = ((await res.json()) as { id: string }).id;

    const { rulings } = (await (await call('GET', `${A}/rulings`, carla)).json()) as { rulings: Ruling[] };
    expect(rulings.find((r) => r.id === rulingA)).toEqual({
      id: rulingA,
      question: `Canhão atravessa parede? ${TAG}`,
      ruling: 'Sim, paredes finas.',
      entry: { id: CANHAO, name: 'Canhão', source: expect.any(String) as string },
      sessionNumber: 2,
      createdBy: 'Ana',
      createdAt: expect.any(String) as string,
    });
  });

  it('o jogador não cadastra; quem não participa recebe 404; a sessão de outra campanha é recusada', async () => {
    expect((await call('POST', `${A}/rulings`, carla, { question: 'Da jogadora', ruling: 'Não.' })).status).toBe(403);
    expect((await call('POST', `${A}/rulings`, davi, { question: 'De fora', ruling: 'Não.' })).status).toBe(404);
    const sessionB = await sessionOf(B, bruno, 1);
    expect((await call('POST', `${A}/rulings`, ana, { question: 'Sessão errada', ruling: 'Não.', sessionId: sessionB })).status).toBe(400);
    expect(await (await call('GET', `${A}/rulings`, davi)).json()).toEqual({ rulings: [] });
  });

  it('na busca do livro, cada um vê as decisões das próprias campanhas, com o nome da campanha', async () => {
    const res = await call('POST', `${B}/rulings`, bruno, { question: `Canhão custa menos? ${TAG}`, ruling: 'Não.', entryId: CANHAO });
    expect(res.status).toBe(201);
    rulingB = ((await res.json()) as { id: string }).id;

    // Ana é mestre da A e jogadora da B: vê as duas, cada uma com a sua campanha.
    expect((await canhaoRulings(ana)).map((r) => r.campaign).sort((x, y) => x.localeCompare(y))).toEqual(['Campanha A', 'Campanha B']);
    // Carla só joga a A.
    expect(await canhaoRulings(carla)).toEqual([{ campaign: 'Campanha A', question: `Canhão atravessa parede? ${TAG}`, ruling: 'Sim, paredes finas.' }]);

    // A lista de uma campanha não traz as decisões da outra, nem para quem joga as duas.
    const { rulings } = (await (await call('GET', `${A}/rulings`, ana)).json()) as { rulings: Ruling[] };
    expect(rulings.map((r) => r.id)).toContain(rulingA);
    expect(rulings.map((r) => r.id)).not.toContain(rulingB);
  });

  it('a busca pelas decisões traz só as das entradas pedidas', async () => {
    const store = depsFromEnv(env).rulings;
    const user = { id: 'a0000000-0000-4000-8000-000000000001', accessToken: ana };
    expect(await store.forEntries(user, ['e0000000-0000-4000-8000-0000000000ff'])).toEqual([]);
    expect((await store.forEntries(user, [CANHAO])).filter((r) => r.question.endsWith(TAG)).map((r) => r.entryId)).toEqual([CANHAO, CANHAO]);
  });

  it('o jogador não apaga; o mestre apaga', async () => {
    expect((await call('DELETE', `${A}/rulings/${rulingA}`, carla)).status).toBe(404);
    const other = await call('POST', `${A}/rulings`, ana, { question: `Outra decisão ${TAG}`, ruling: 'Fica.' });
    rulingA2 = ((await other.json()) as { id: string }).id;
    expect((await call('DELETE', `${A}/rulings/${rulingA}`, ana)).status).toBe(204);
    rulingA = '';
    const { rulings } = (await (await call('GET', `${A}/rulings`, ana)).json()) as { rulings: Ruling[] };
    expect(rulings.map((r) => r.id)).toContain(rulingA2);
    expect(await canhaoRulings(carla)).toEqual([]);
  });
});
