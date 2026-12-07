/**
 * Convites contra o Supabase local (npx supabase start + db reset), com o seed: login real, funções
 * reais e RLS real (ADR-50).
 *
 * Os outros testes de integração dependem de quem participa de quê, então este cria a própria
 * campanha (da Carla) e só põe nela o Bruno, que já vê o livro por outras campanhas.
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

let ana: string;
let bruno: string;
let carla: string;
let campaignId: string;

beforeAll(async () => {
  [ana, bruno, carla] = await Promise.all([login('ana@rpgroup.test'), login('bruno@rpgroup.test'), login('carla@rpgroup.test')]);
  const { rulesets } = (await (await call('GET', '/rulesets', carla)).json()) as { rulesets: { id: string; name: string }[] };
  const naruto = rulesets.find((r) => r.name === 'Naruto Shinobi no Sho');
  if (!naruto) throw new Error('Sistema não encontrado');
  const created = await call('POST', '/campaigns', carla, { name: `Convites ${String(Date.now())}`, rulesetId: naruto.id });
  ({ id: campaignId } = (await created.json()) as { id: string });
});

describe('convites com o Supabase local', () => {
  it('a mestre gera, lista e o jogador entra com o código; revogado não vale mais', async () => {
    const res = await call('POST', `/campaigns/${campaignId}/invites`, carla);
    expect(res.status).toBe(201);
    const invite = (await res.json()) as { id: string; code: string; expiresAt: string };
    expect(invite.code).toMatch(/^[0-9a-f]{32}$/);

    const listed = (await (await call('GET', `/campaigns/${campaignId}/invites`, carla)).json()) as { invites: { id: string }[] };
    expect(listed.invites.map((i) => i.id)).toContain(invite.id);
    expect(JSON.stringify(listed)).not.toContain(invite.code);

    const joined = await call('POST', '/campaigns/join', bruno, { code: invite.code.toUpperCase() });
    expect(await joined.json()).toEqual({ campaignId });
    const { campaigns } = (await (await call('GET', '/campaigns', bruno)).json()) as { campaigns: { id: string; role: string }[] };
    expect(campaigns.find((c) => c.id === campaignId)?.role).toBe('player');

    expect((await call('DELETE', `/campaigns/${campaignId}/invites/${invite.id}`, carla)).status).toBe(204);
    const revoked = await call('POST', '/campaigns/join', ana, { code: invite.code });
    expect(revoked.status).toBe(400);
    expect(await revoked.json()).toEqual({ error: 'invalid_invite' });
  });

  it('quem não é mestre da campanha não gera, não vê e não revoga convites', async () => {
    const invite = (await (await call('POST', `/campaigns/${campaignId}/invites`, carla)).json()) as { id: string };
    expect((await call('POST', `/campaigns/${campaignId}/invites`, bruno)).status).toBe(403);
    expect(await (await call('GET', `/campaigns/${campaignId}/invites`, bruno)).json()).toEqual({ invites: [] });
    expect((await call('DELETE', `/campaigns/${campaignId}/invites/${invite.id}`, ana)).status).toBe(404);
  });

  it('código errado dá o mesmo erro', async () => {
    const res = await call('POST', '/campaigns/join', ana, { code: '0123456789abcdef0123456789abcdef' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid_invite' });
  });
});
