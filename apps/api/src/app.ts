import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { HTTPException } from 'hono/http-exception';
import { requireUser, type AuthVariables } from './auth.ts';
import type { GetOwnProfile } from './profiles.ts';
import type { HonoJsonWebKey } from 'hono/utils/jwt/jws';

export type AppDeps = {
  /** Chaves públicas do Supabase Auth. */
  keys: () => Promise<HonoJsonWebKey[]>;
  /** Emissor esperado nos tokens: `${SUPABASE_URL}/auth/v1`. */
  issuer: string;
  getOwnProfile: GetOwnProfile;
  /** Única origem do navegador que pode chamar a API (o frontend). */
  webOrigin: string;
};

export function createApp(deps: AppDeps) {
  const app = new Hono<{ Variables: AuthVariables }>();

  // O token vai no cabeçalho Authorization, não em cookie: sem credenciais no CORS.
  app.use('*', cors({ origin: deps.webOrigin, allowMethods: ['GET'], allowHeaders: ['Authorization'], maxAge: 600 }));

  app.get('/health', (c) => c.json({ status: 'ok' }));

  app.get('/me', requireUser({ keys: deps.keys, issuer: deps.issuer }), async (c) => {
    const user = c.get('user');
    const profile = await deps.getOwnProfile(user);
    if (!profile) return c.json({ error: 'not_found' }, 404);
    return c.json({ id: profile.id, displayName: profile.display_name });
  });

  app.notFound((c) => c.json({ error: 'not_found' }, 404));

  app.onError((err, c) => {
    if (err instanceof HTTPException) {
      // Erros esperados, como token ausente ou inválido. Mantém o status, sem detalhes.
      return c.json({ error: err.status === 401 ? 'unauthorized' : 'error' }, err.status);
    }
    // Registra só a mensagem; nunca dados da requisição (ADR-19).
    console.error(JSON.stringify({ level: 'error', path: c.req.path, message: err.message }));
    return c.json({ error: 'internal_error' }, 500);
  });

  return app;
}
