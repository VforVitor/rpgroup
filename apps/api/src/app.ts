import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { HTTPException } from 'hono/http-exception';
import { requireUser, type AuthVariables } from './auth.ts';
import type { GetOwnProfile } from './profiles.ts';
import type { SearchRules } from './rules.ts';
import { z } from 'zod';
import type { HonoJsonWebKey } from 'hono/utils/jwt/jws';

export type AppDeps = {
  /** Chaves públicas do Supabase Auth. */
  keys: () => Promise<HonoJsonWebKey[]>;
  /** Emissor esperado nos tokens: `${SUPABASE_URL}/auth/v1`. */
  issuer: string;
  getOwnProfile: GetOwnProfile;
  searchRules: SearchRules;
  /** Diz se uma origem de navegador pode chamar a API (CORS). Ver `origins.ts`. */
  isAllowedOrigin: (origin: string) => boolean;
  /** Commit publicado, ou null fora do Render. */
  commit: string | null;
};

/** A consulta da busca: sem espaços nas pontas, de 1 a 100 caracteres. */
const searchQuery = z.string().trim().min(1).max(100);

export function createApp(deps: AppDeps) {
  const app = new Hono<{ Variables: AuthVariables }>();

  // O token vai no cabeçalho Authorization, não em cookie: sem credenciais no CORS.
  app.use('*', cors({ origin: (origin) => (deps.isAllowedOrigin(origin) ? origin : null), allowMethods: ['GET'], allowHeaders: ['Authorization'], maxAge: 600 }));

  // O commit já é público (repositório aberto); o smoke test usa para saber se a versão nova entrou.
  app.get('/health', (c) => c.json({ status: 'ok', commit: deps.commit }));

  app.get('/me', requireUser({ keys: deps.keys, issuer: deps.issuer }), async (c) => {
    const user = c.get('user');
    const profile = await deps.getOwnProfile(user);
    if (!profile) return c.json({ error: 'not_found' }, 404);
    return c.json({ id: profile.id, displayName: profile.display_name });
  });

  // Busca direta no livro, sem LLM (docs/arquitetura.md, 6.1).
  app.get('/rules/search', requireUser({ keys: deps.keys, issuer: deps.issuer }), async (c) => {
    const query = searchQuery.safeParse(c.req.query('q'));
    if (!query.success) return c.json({ error: 'invalid_query' }, 400);
    const results = await deps.searchRules(c.get('user'), query.data);
    return c.json({ results });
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
