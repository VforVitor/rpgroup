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
  techniques: z.array(z.object({ customName: z.string(), character: z.string() })),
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

const rulesetsSchema = z.object({ rulesets: z.array(z.object({ id: z.uuid(), name: z.string() })) });
const campaignSchema = z.object({ id: z.uuid(), name: z.string(), role: z.enum(['gm', 'player']), ruleset: z.string() });
const campaignsSchema = z.object({ campaigns: z.array(campaignSchema) });
const createdSchema = z.object({ id: z.uuid() });

export type Ruleset = z.infer<typeof rulesetsSchema>['rulesets'][number];
export type Campaign = z.infer<typeof campaignSchema>;

/** Sistemas de regras que uma campanha nova pode usar. */
export async function fetchRulesets(apiUrl: string, accessToken: string, fetchFn: typeof fetch = fetch): Promise<Ruleset[]> {
  const res = await fetchFn(`${apiUrl}/rulesets`, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!res.ok) throw new ApiError(res.status);
  return rulesetsSchema.parse(await res.json()).rulesets;
}

/** Campanhas de que o usuário participa, com o papel dele em cada uma. */
export async function fetchCampaigns(apiUrl: string, accessToken: string, fetchFn: typeof fetch = fetch): Promise<Campaign[]> {
  const res = await fetchFn(`${apiUrl}/campaigns`, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!res.ok) throw new ApiError(res.status);
  return campaignsSchema.parse(await res.json()).campaigns;
}

/** Cria uma campanha com o usuário como mestre e devolve o id dela. */
export async function createCampaign(
  apiUrl: string,
  accessToken: string,
  input: { name: string; rulesetId: string },
  fetchFn: typeof fetch = fetch,
): Promise<string> {
  const res = await fetchFn(`${apiUrl}/campaigns`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new ApiError(res.status);
  return createdSchema.parse(await res.json()).id;
}
