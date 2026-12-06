/**
 * Campanhas contra o Supabase local (npx supabase start + db reset), com o seed.
 * Usa o login real dos usuários de teste, a função create_campaign real e o RLS real.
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

const get = (path: string, token: string) => app.request(path, { headers: { Authorization: `Bearer ${token}` } });
const create = (token: string, body: unknown) =>
  app.request('/campaigns', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  });

type Campaigns = { campaigns: { id: string; name: string; role: string; ruleset: string }[] };
type Rulesets = { rulesets: { id: string; name: string }[] };

let ana: string;
let carla: string;
let davi: string;
let narutoId: string;

beforeAll(async () => {
  // Usuários do supabase/seed.sql. Davi não tem campanha e continua sem: a busca dele precisa vir vazia.
  [ana, carla, davi] = await Promise.all([
    login('ana@rpgroup.test'),
    login('carla@rpgroup.test'),
    login('davi@rpgroup.test'),
  ]);
  const { rulesets } = (await (await get('/rulesets', ana)).json()) as Rulesets;
  const naruto = rulesets.find((r) => r.name === 'Naruto Shinobi no Sho');
  if (!naruto) throw new Error('O sistema Naruto Shinobi no Sho não está no banco');
  narutoId = naruto.id;
});

describe('campanhas com o Supabase local', () => {
  it('cada um vê só as próprias campanhas, com o papel de cada uma (ADR-06)', async () => {
    const { campaigns } = (await (await get('/campaigns', ana)).json()) as Campaigns;
    expect(campaigns).toEqual([
      { id: 'c0000000-0000-4000-8000-00000000000a', name: 'Campanha A', role: 'gm', ruleset: 'Naruto Shinobi no Sho' },
      { id: 'c0000000-0000-4000-8000-00000000000b', name: 'Campanha B', role: 'player', ruleset: 'Naruto Shinobi no Sho' },
    ]);
    expect(await (await get('/campaigns', davi)).json()).toEqual({ campaigns: [] });
  });

  it('quem cria a campanha vira o mestre dela', async () => {
    // O banco local acumula campanhas entre execuções; o nome único separa a desta.
    const name = `Integração ${String(Date.now())}`;
    const res = await create(carla, { name, rulesetId: narutoId });
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };

    const { campaigns } = (await (await get('/campaigns', carla)).json()) as Campaigns;
    expect(campaigns).toContainEqual({ id, name, role: 'gm', ruleset: 'Naruto Shinobi no Sho' });
    const others = (await (await get('/campaigns', ana)).json()) as Campaigns;
    expect(others.campaigns.map((c) => c.id)).not.toContain(id);
  });

  it('recusa um sistema que não existe', async () => {
    const res = await create(carla, { name: 'Sem sistema', rulesetId: '00000000-0000-4000-8000-000000000000' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'unknown_ruleset' });
  });
});
