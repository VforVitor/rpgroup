/**
 * Sessões contra o Supabase local (npx supabase start + db reset), com o seed: login real e RLS real.
 * A sessão criada aqui tem um número alto e é apagada no fim, para não mexer nos outros testes.
 */
import { createClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import { parseEnv } from '../src/env.ts';
import { createAppFromEnv } from '../src/from-env.ts';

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

// Do seed: Campanha A (Ana mestre, Carla jogadora), com as sessões 1 e 2.
const base = '/campaigns/c0000000-0000-4000-8000-00000000000a/sessions';
type Listed = { sessions: { id: string; number: number; playedOn: string | null }[] };

let ana: string;
let carla: string;
let davi: string;

beforeAll(async () => {
  [ana, carla, davi] = await Promise.all([login('ana@rpgroup.test'), login('carla@rpgroup.test'), login('davi@rpgroup.test')]);
});

describe('sessões com o Supabase local', () => {
  it('os membros veem as sessões da campanha, da mais recente para a mais antiga', async () => {
    for (const token of [ana, carla]) {
      const { sessions } = (await (await call('GET', base, token)).json()) as Listed;
      // As contagens variam com os outros testes, que rodam em paralelo; aqui só o que é do seed.
      const seed = sessions.filter((s) => s.number <= 2).map(({ id, number, playedOn }) => ({ id, number, playedOn }));
      expect(seed).toEqual([
        { id: expect.any(String) as string, number: 2, playedOn: '2026-11-21' },
        { id: expect.any(String) as string, number: 1, playedOn: '2026-10-17' },
      ]);
    }
    expect(await (await call('GET', base, davi)).json()).toEqual({ sessions: [] });
  });

  it('a mestre cria e apaga; número repetido dá 409', async () => {
    const number = 1000 + (Date.now() % 8000);
    const created = await call('POST', base, ana, { number, playedOn: '2026-12-05' });
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };

    const repeated = await call('POST', base, ana, { number });
    expect(repeated.status).toBe(409);
    expect(await repeated.json()).toEqual({ error: 'number_taken' });

    expect((await call('DELETE', `${base}/${id}`, carla)).status).toBe(404);
    expect((await call('DELETE', `${base}/${id}`, ana)).status).toBe(204);
  });

  it('a jogadora não cria sessão', async () => {
    const res = await call('POST', base, carla, { number: 9999 });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'forbidden' });
  });
});
