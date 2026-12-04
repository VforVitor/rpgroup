/**
 * Teste de integração contra o Supabase local (npx supabase start + db reset).
 * Usa o JWKS real, o login real de um usuário do seed e o RLS real.
 */
import { createClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { cachedJwks } from '../src/auth.ts';
import { parseEnv } from '../src/env.ts';
import { supabaseGetOwnProfile } from '../src/profiles.ts';

// O CORS não importa aqui; a origem só completa a configuração.
const env = parseEnv({ WEB_ORIGIN: 'http://localhost:5173', ...process.env });
const authUrl = `${env.SUPABASE_URL}/auth/v1`;
const app = createApp({
  keys: cachedJwks(`${authUrl}/.well-known/jwks.json`),
  issuer: authUrl,
  getOwnProfile: supabaseGetOwnProfile(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY),
  webOrigin: env.WEB_ORIGIN,
});

let token: string;

beforeAll(async () => {
  const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
  // Usuário de teste do supabase/seed.sql.
  const { data, error } = await supabase.auth.signInWithPassword({
    email: 'bruno@rpgroup.test',
    password: 'senha-de-teste',
  });
  if (error) throw new Error(`Login do usuário de teste falhou: ${error.message}`);
  token = data.session.access_token;
});

describe('GET /me com o Supabase local', () => {
  it('devolve o perfil do usuário logado', async () => {
    const res = await app.request('/me', { headers: { Authorization: `Bearer ${token}` } });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: 'a0000000-0000-4000-8000-000000000002', displayName: 'Bruno' });
  });

  it('recusa um token adulterado', async () => {
    const [header, payload, signature] = token.split('.') as [string, string, string];
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString()) as Record<string, unknown>;
    const forged = Buffer.from(JSON.stringify({ ...claims, sub: 'a0000000-0000-4000-8000-000000000001' })).toString('base64url');

    const res = await app.request('/me', { headers: { Authorization: `Bearer ${header}.${forged}.${signature}` } });
    expect(res.status).toBe(401);
  });
});
