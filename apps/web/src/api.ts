import { z } from 'zod';

const meSchema = z.object({ id: z.uuid(), displayName: z.string() });

export type Me = z.infer<typeof meSchema>;

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`A API respondeu com status ${String(status)}`);
    this.name = 'ApiError';
    this.status = status;
  }
}

/** Busca o perfil de quem está logado, enviando o JWT do próprio usuário. */
export async function fetchMe(apiUrl: string, accessToken: string, fetchFn: typeof fetch = fetch): Promise<Me> {
  const res = await fetchFn(`${apiUrl}/me`, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!res.ok) throw new ApiError(res.status);
  // A resposta é validada antes de chegar à interface.
  return meSchema.parse(await res.json());
}

const ruleEntrySchema = z.object({
  id: z.uuid(),
  kind: z.string(),
  name: z.string(),
  source: z.string(),
  sourcePath: z.string(),
  data: z.record(z.string(), z.unknown()),
  body: z.string(),
});

const searchSchema = z.object({ results: z.array(ruleEntrySchema) });

export type RuleEntry = z.infer<typeof ruleEntrySchema>;

/** Busca entradas do livro pelo nome ou pelo texto, com o JWT do usuário (o RLS decide o que ele vê). */
export async function searchRules(
  apiUrl: string,
  accessToken: string,
  query: string,
  fetchFn: typeof fetch = fetch,
): Promise<RuleEntry[]> {
  const res = await fetchFn(`${apiUrl}/rules/search?q=${encodeURIComponent(query)}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new ApiError(res.status);
  return searchSchema.parse(await res.json()).results;
}
