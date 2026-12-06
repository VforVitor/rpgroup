/**
 * Busca no livro contra o Supabase local (npx supabase start + db reset), com o seed.
 * Usa o login real dos usuários de teste, a função real e o RLS real.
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

const search = (token: string, q: string) =>
  app.request(`/rules/search?q=${encodeURIComponent(q)}`, { headers: { Authorization: `Bearer ${token}` } });

const resultsSchema = (body: unknown) => body as { results: { name: string; kind: string; source: string; data: unknown }[] };

let ana: string;
let davi: string;

beforeAll(async () => {
  // Usuários do supabase/seed.sql: Ana joga campanhas do Shinobi no Sho; Davi não tem campanha.
  [ana, davi] = await Promise.all([login('ana@rpgroup.test'), login('davi@rpgroup.test')]);
});

describe('GET /rules/search com o Supabase local', () => {
  it('quem participa de uma campanha do sistema acha a entrada pelo nome, com página e campos', async () => {
    const res = await search(ana, 'canhão');
    expect(res.status).toBe(200);
    const { results } = resultsSchema(await res.json());
    expect(results[0]).toMatchObject({
      name: 'Canhão',
      kind: 'effect',
      source: 'Livro Básico, p. 95',
      data: { level: 1, action: 'Padrão', damage: 'comum do poder' },
    });
  });

  it('acha sem os acentos, como se digita no celular (ADR-46)', async () => {
    const { results } = resultsSchema(await (await search(ana, 'canhao')).json());
    expect(results[0]?.name).toBe('Canhão');
  });

  it('acha pelo texto, não só pelo nome', async () => {
    const { results } = resultsSchema(await (await search(ana, 'destreza')).json());
    expect(results.map((r) => r.name)).toContain('Acuidade');
  });

  it('quem não tem campanha não acha nada (RLS)', async () => {
    const res = await search(davi, 'canhão');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ results: [] });
  });
});
