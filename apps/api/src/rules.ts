import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';

export type RuleEntry = {
  id: string;
  kind: string;
  name: string;
  source: string;
  sourcePath: string;
  data: Record<string, unknown>;
  body: string;
  /** Técnicas de personagens cujo nome personalizado bateu com a consulta (ADR-30). */
  techniques: { customName: string; character: string }[];
};

/** Busca entradas do livro pelo nome ou pelo texto. Implementações reais consultam como o usuário (RLS). */
export type SearchRules = (user: { id: string; accessToken: string }, query: string) => Promise<RuleEntry[]>;

export const SEARCH_LIMIT = 20;

const rowSchema = z.object({
  id: z.uuid(),
  kind: z.string(),
  name: z.string(),
  source: z.string(),
  source_path: z.string(),
  data: z.record(z.string(), z.unknown()),
  body: z.string(),
  techniques: z.array(z.object({ customName: z.string(), character: z.string() })),
});

/**
 * Chama a função public.search_rule_entries com o JWT do usuário. A função é security invoker,
 * então o RLS decide o que ele vê; nunca usa a service_role (ADR-13, ADR-14).
 */
export function supabaseSearchRules(supabaseUrl: string, publishableKey: string): SearchRules {
  return async ({ accessToken }, query) => {
    const client = createClient(supabaseUrl, publishableKey, {
      accessToken: () => Promise.resolve(accessToken),
    });
    const response = await client.rpc('search_rule_entries', { p_query: query, p_limit: SEARCH_LIMIT });
    if (response.error) throw new Error(`Falha na busca de regras: ${response.error.code}`);
    // A resposta vem sem tipo; o schema confere antes de usar.
    const rows: unknown = response.data;
    return z
      .array(rowSchema)
      .parse(rows)
      .map(({ source_path, ...row }) => ({ ...row, sourcePath: source_path }));
  };
}
