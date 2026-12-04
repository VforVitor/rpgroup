import { z } from 'zod';

// Só valores públicos: tudo o que o Vite expõe vai para o navegador.
const envSchema = z.object({
  VITE_SUPABASE_URL: z.url(),
  VITE_SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
  VITE_API_URL: z.url(),
});

export type WebEnv = {
  supabaseUrl: string;
  supabasePublishableKey: string;
  apiUrl: string;
};

export function parseEnv(source: Record<string, unknown>): WebEnv {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const names = result.error.issues.map((issue) => issue.path.join('.')).join(', ');
    throw new Error(`Variáveis de ambiente inválidas ou ausentes: ${names}`);
  }
  return {
    supabaseUrl: result.data.VITE_SUPABASE_URL,
    supabasePublishableKey: result.data.VITE_SUPABASE_PUBLISHABLE_KEY,
    apiUrl: result.data.VITE_API_URL.replace(/\/+$/, ''),
  };
}
