import type { MiddlewareHandler } from 'hono';
import { jwk } from 'hono/jwk';
import type { HonoJsonWebKey } from 'hono/utils/jwt/jws';

export type AuthUser = { id: string; accessToken: string };

export type AuthVariables = { user: AuthUser; jwtPayload: unknown };

type KeyProvider = () => Promise<HonoJsonWebKey[]>;

/**
 * Busca as chaves públicas do Supabase Auth e guarda em memória por `ttlMs`.
 * Sem cache, cada requisição faria uma chamada extra ao Supabase.
 */
export function cachedJwks(
  jwksUrl: string,
  { ttlMs = 10 * 60_000, fetchFn = fetch, now = Date.now } = {},
): KeyProvider {
  let cache: { keys: HonoJsonWebKey[]; expiresAt: number } | undefined;

  return async () => {
    if (cache && now() < cache.expiresAt) return cache.keys;

    const response = await fetchFn(jwksUrl);
    if (!response.ok) throw new Error(`Falha ao buscar as chaves do Supabase Auth: HTTP ${String(response.status)}`);
    const body = (await response.json()) as { keys?: HonoJsonWebKey[] };
    if (!Array.isArray(body.keys) || body.keys.length === 0) {
      throw new Error('O Supabase Auth não devolveu nenhuma chave pública');
    }

    cache = { keys: body.keys, expiresAt: now() + ttlMs };
    return cache.keys;
  };
}

/**
 * Exige um JWT válido do Supabase Auth, emitido para um usuário logado.
 * Confere assinatura (chaves assimétricas), expiração, emissor e audiência.
 */
export function requireUser(options: { keys: KeyProvider; issuer: string }): MiddlewareHandler<{
  Variables: AuthVariables;
}> {
  const verifyJwt = jwk({
    keys: options.keys,
    alg: ['ES256', 'RS256'],
    verification: { iss: options.issuer, aud: 'authenticated' },
  });

  return async (c, next) => {
    await verifyJwt(c, async () => {
      const payload = c.get('jwtPayload') as { sub?: unknown; role?: unknown };
      if (typeof payload.sub !== 'string' || payload.role !== 'authenticated') {
        c.res = c.json({ error: 'unauthorized' }, 401);
        return;
      }
      const accessToken = c.req.header('Authorization')?.replace(/^Bearer\s+/i, '') ?? '';
      c.set('user', { id: payload.sub, accessToken });
      await next();
    });
  };
}
