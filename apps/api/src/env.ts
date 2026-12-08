import { z } from 'zod';
import { SLUG } from './origins.ts';

const envSchema = z
  .object({
    SUPABASE_URL: z.url(),
    // Chave pública (publishable/anon). O RLS se aplica a tudo o que ela faz.
    SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
    // Origem do frontend, para o CORS. Sem barra no fim.
    WEB_ORIGIN: z.url().transform((url) => url.replace(/\/+$/, '')),
    PORT: z.coerce.number().int().positive().default(3000),
    // Em qual ambiente a API está rodando. Produção tem regras mais estritas.
    DEPLOY_ENV: z.enum(['local', 'staging', 'production']).default('local'),
    // Previews da Vercel liberados no CORS (só staging, ADR-41 e ADR-45). Os dois juntos ou nenhum.
    VERCEL_PREVIEW_PROJECT: z.string().regex(SLUG).optional(),
    VERCEL_PREVIEW_SCOPE: z.string().regex(SLUG).optional(),
    // Commit publicado, preenchido pelo Render. O smoke test confere a versão no /health.
    RENDER_GIT_COMMIT: z.string().regex(/^[0-9a-f]{7,40}$/).optional(),
    // Provedor de LLM no formato da OpenAI (ADR-52): o endereço até /v1, o token e o modelo. Os três
    // juntos ou nenhum; sem eles, a API sobe e só a extração responde que não está configurada.
    LLM_API_URL: z.url().transform((url) => url.replace(/\/+$/, '')).optional(),
    LLM_API_KEY: z.string().min(1).optional(),
    LLM_MODEL: z.string().min(1).optional(),
  })
  .superRefine((env, ctx) => {
    const hasProject = env.VERCEL_PREVIEW_PROJECT !== undefined;
    const hasScope = env.VERCEL_PREVIEW_SCOPE !== undefined;
    if (hasProject !== hasScope) {
      ctx.addIssue({ code: 'custom', path: [hasProject ? 'VERCEL_PREVIEW_SCOPE' : 'VERCEL_PREVIEW_PROJECT'], message: 'obrigatória junto com a outra' });
    }
    const llm = [env.LLM_API_URL, env.LLM_API_KEY, env.LLM_MODEL].filter((v) => v !== undefined).length;
    if (llm !== 0 && llm !== 3) {
      ctx.addIssue({ code: 'custom', path: ['LLM_API_URL'], message: 'LLM_API_URL, LLM_API_KEY e LLM_MODEL vão juntas' });
    }
    if (env.DEPLOY_ENV === 'production' && (hasProject || hasScope)) {
      // Produção aceita só a origem exata do frontend.
      ctx.addIssue({ code: 'custom', path: ['VERCEL_PREVIEW_PROJECT'], message: 'proibida em produção' });
    }
  });

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    // Mostra só os nomes das variáveis com problema, nunca os valores.
    const names = [...new Set(result.error.issues.map((issue) => issue.path.join('.')))].join(', ');
    throw new Error(`Variáveis de ambiente inválidas ou ausentes: ${names}`);
  }
  return result.data;
}
