import { sign } from 'hono/jwt';
import type { HonoJsonWebKey } from 'hono/utils/jwt/jws';

export const ISSUER = 'http://supabase.test/auth/v1';

/** Gera um par de chaves ES256, como as chaves de assinatura do Supabase Auth. */
export async function makeSigningKey(kid: string) {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const publicJwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid, alg: 'ES256' } as HonoJsonWebKey;
  const privateJwk = { ...(await crypto.subtle.exportKey('jwk', pair.privateKey)), kid, alg: 'ES256' } as HonoJsonWebKey;
  return { publicJwk, privateJwk };
}

/** Assina um token com o formato dos tokens do Supabase Auth; `overrides` muda qualquer claim. */
export function makeToken(privateJwk: HonoJsonWebKey, overrides: Record<string, unknown> = {}) {
  const now = Math.floor(Date.now() / 1000);
  return sign(
    {
      sub: 'a0000000-0000-4000-8000-000000000001',
      role: 'authenticated',
      aud: 'authenticated',
      iss: ISSUER,
      iat: now,
      exp: now + 3600,
      ...overrides,
    },
    privateJwk,
    'ES256',
  );
}
