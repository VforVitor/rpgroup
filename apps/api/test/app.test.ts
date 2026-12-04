import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { HonoJsonWebKey } from 'hono/utils/jwt/jws';
import { createApp } from '../src/app.ts';
import type { GetOwnProfile } from '../src/profiles.ts';
import { ISSUER, makeSigningKey, makeToken } from './helpers.ts';

const USER_ID = 'a0000000-0000-4000-8000-000000000001';
const WEB_ORIGIN = 'http://web.test';

let publicJwk: HonoJsonWebKey;
let privateJwk: HonoJsonWebKey;
let otherPrivateJwk: HonoJsonWebKey;

beforeAll(async () => {
  ({ publicJwk, privateJwk } = await makeSigningKey('key-1'));
  // Mesmo kid, chave diferente: simula um token forjado.
  ({ privateJwk: otherPrivateJwk } = await makeSigningKey('key-1'));
});

function setup(getOwnProfile: GetOwnProfile = () => Promise.resolve({ id: USER_ID, display_name: 'Ana' })) {
  const spy = vi.fn(getOwnProfile);
  const app = createApp({ keys: () => Promise.resolve([publicJwk]), issuer: ISSUER, getOwnProfile: spy, webOrigin: WEB_ORIGIN });
  const get = (path: string, token?: string) =>
    app.request(path, token ? { headers: { Authorization: `Bearer ${token}` } } : {});
  return { app, get, getOwnProfile: spy };
}

describe('GET /health', () => {
  it('responde sem autenticação', async () => {
    const res = await setup().get('/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'quebrado de propósito' });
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
    const { get } = setup(() => Promise.resolve(null));
    const res = await get('/me', await makeToken(privateJwk));
    expect(res.status).toBe(404);
  });

  it('devolve 500 genérico, sem detalhes, quando a consulta falha', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { get } = setup(() => Promise.reject(new Error('banco fora do ar')));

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

describe('rotas desconhecidas', () => {
  it('devolvem 404 em JSON', async () => {
    const res = await setup().get('/nao-existe');
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found' });
  });
});

describe('CORS', () => {
  const preflight = (origin: string) =>
    setup().app.request('/me', {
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

  it('não libera outras origens', async () => {
    const res = await preflight('http://evil.test');
    expect(res.headers.get('Access-Control-Allow-Origin')).not.toBe('http://evil.test');
    expect(res.headers.get('Access-Control-Allow-Origin')).not.toBe('*');
  });

  it('marca a origem do frontend também nas respostas normais', async () => {
    const res = await setup().app.request('/health', { headers: { Origin: WEB_ORIGIN } });
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(WEB_ORIGIN);
  });
});
