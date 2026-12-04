import { z } from 'zod';

const envSchema = z.object({
  SUPABASE_URL: z.url(),
  // Chave pública (publishable/anon). O RLS se aplica a tudo o que ela faz.
  SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
  // Origem do frontend, para o CORS. Sem barra no fim.
  WEB_ORIGIN: z.url().transform((url) => url.replace(/\/+$/, '')),
  PORT: z.coerce.number().int().positive().default(3000),
});

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    // Mostra só os nomes das variáveis com problema, nunca os valores.
    const names = result.error.issues.map((issue) => issue.path.join('.')).join(', ');
    throw new Error(`Variáveis de ambiente inválidas ou ausentes: ${names}`);
  }
  return result.data;
}

// Erro de tipo de propósito (treino do CI).
export const quebrado: number = 'texto';
