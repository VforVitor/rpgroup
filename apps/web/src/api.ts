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
  /** As decisões do mestre ligadas à entrada, nas campanhas do usuário, com o nome da campanha (ADR-35). */
  rulings: z.array(z.object({ campaign: z.string(), question: z.string(), ruling: z.string() })).default([]),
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

const inviteSchema = z.object({ id: z.uuid(), createdAt: z.string(), expiresAt: z.string() });
const newInviteSchema = z.object({ id: z.uuid(), code: z.string().regex(/^[0-9a-f]{32}$/), expiresAt: z.string() });

export type Invite = z.infer<typeof inviteSchema>;
export type NewInvite = z.infer<typeof newInviteSchema>;

const auth = (accessToken: string) => ({ Authorization: `Bearer ${accessToken}` });

/** Convites ainda válidos de uma campanha (só o mestre vê). */
export async function fetchInvites(apiUrl: string, accessToken: string, campaignId: string, fetchFn: typeof fetch = fetch): Promise<Invite[]> {
  const res = await fetchFn(`${apiUrl}/campaigns/${encodeURIComponent(campaignId)}/invites`, { headers: auth(accessToken) });
  if (!res.ok) throw new ApiError(res.status);
  return z.object({ invites: z.array(inviteSchema) }).parse(await res.json()).invites;
}

/** Gera um convite. O código só vem nesta resposta. */
export async function createInvite(apiUrl: string, accessToken: string, campaignId: string, fetchFn: typeof fetch = fetch): Promise<NewInvite> {
  const res = await fetchFn(`${apiUrl}/campaigns/${encodeURIComponent(campaignId)}/invites`, { method: 'POST', headers: auth(accessToken) });
  if (!res.ok) throw new ApiError(res.status);
  return newInviteSchema.parse(await res.json());
}

export async function revokeInvite(apiUrl: string, accessToken: string, campaignId: string, inviteId: string, fetchFn: typeof fetch = fetch): Promise<void> {
  const res = await fetchFn(`${apiUrl}/campaigns/${encodeURIComponent(campaignId)}/invites/${encodeURIComponent(inviteId)}`, {
    method: 'DELETE',
    headers: auth(accessToken),
  });
  if (!res.ok) throw new ApiError(res.status);
}

/** Entra numa campanha com o código do convite e devolve o id dela. */
export async function joinCampaign(apiUrl: string, accessToken: string, code: string, fetchFn: typeof fetch = fetch): Promise<string> {
  const res = await fetchFn(`${apiUrl}/campaigns/join`, {
    method: 'POST',
    headers: { ...auth(accessToken), 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  });
  if (!res.ok) throw new ApiError(res.status);
  return z.object({ campaignId: z.uuid() }).parse(await res.json()).campaignId;
}

const characterSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  kind: z.enum(['pc', 'npc']),
  visibility: z.enum(['public', 'gm_only']),
  ownedByMe: z.boolean(),
  techniques: z.array(z.object({ name: z.string(), customName: z.string().nullable(), powerLevel: z.int().nullable() })),
  // Os números de destaque da ficha, calculados pelo módulo do sistema na API. O padrão cobre a
  // API anterior durante o deploy (o site pode publicar antes dela).
  stats: z.array(z.object({ label: z.string(), value: z.number() })).nullable().default(null),
});
export type Character = z.infer<typeof characterSchema>;

/**
 * O relatório da validação da ficha. Os campos vêm do módulo do sistema na API; a tela usa só
 * o que é comum: os valores calculados como texto, as divergências e as regras quebradas.
 */
const reportSchema = z.object({
  computed: z.record(z.string(), z.unknown()),
  divergences: z.array(
    z.object({ label: z.string(), written: z.number().nullable(), expected: z.number().nullable(), note: z.string().optional() }),
  ),
  violations: z.array(z.object({ rule: z.string(), message: z.string() })),
  grantedReason: z.string().optional(),
});
export type SheetReport = z.infer<typeof reportSchema>;

const validationSchema = z.union([
  z.object({ ok: z.literal(true), report: reportSchema }),
  z.object({ ok: z.literal(false), problems: z.array(z.string()) }),
]);
export type SheetValidation = z.infer<typeof validationSchema>;

export type NewTechnique = { entryId: string; customName?: string; powerLevel?: number };
export type NewCharacter = { name: string; kind: 'pc' | 'npc'; visibility: 'public' | 'gm_only'; sheet?: unknown; techniques: NewTechnique[] };

/** Por que a API não salvou: o que a tela precisa para explicar ao usuário. */
export type SaveFailure =
  | { error: 'invalid_sheet'; problems: string[] }
  | { error: 'rules_broken'; violations: { rule: string; message: string }[] }
  | { error: 'invalid_technique' | 'forbidden' | 'failed' };

const saveFailureSchema = z.union([
  z.object({ error: z.literal('invalid_sheet'), problems: z.array(z.string()) }),
  z.object({ error: z.literal('rules_broken'), violations: z.array(z.object({ rule: z.string(), message: z.string() })) }),
  z.object({ error: z.enum(['invalid_technique', 'forbidden']) }),
]);

const charactersUrl = (apiUrl: string, campaignId: string) => `${apiUrl}/campaigns/${encodeURIComponent(campaignId)}/characters`;

/** Os personagens da campanha que o usuário vê. */
export async function fetchCharacters(apiUrl: string, accessToken: string, campaignId: string, fetchFn: typeof fetch = fetch): Promise<Character[]> {
  const res = await fetchFn(charactersUrl(apiUrl, campaignId), { headers: auth(accessToken) });
  if (!res.ok) throw new ApiError(res.status);
  return z.object({ characters: z.array(characterSchema) }).parse(await res.json()).characters;
}

/** Valida a ficha pelo módulo do sistema da campanha, sem salvar. */
export async function validateSheet(apiUrl: string, accessToken: string, campaignId: string, sheet: unknown, fetchFn: typeof fetch = fetch): Promise<SheetValidation> {
  const res = await fetchFn(`${charactersUrl(apiUrl, campaignId)}/validate`, {
    method: 'POST',
    headers: { ...auth(accessToken), 'Content-Type': 'application/json' },
    body: JSON.stringify(sheet),
  });
  if (!res.ok) throw new ApiError(res.status);
  return validationSchema.parse(await res.json());
}

/** Salva o personagem. Devolve o id, ou por que a API recusou. */
export async function saveCharacter(
  apiUrl: string,
  accessToken: string,
  campaignId: string,
  character: NewCharacter,
  fetchFn: typeof fetch = fetch,
): Promise<{ id: string } | SaveFailure> {
  const res = await fetchFn(charactersUrl(apiUrl, campaignId), {
    method: 'POST',
    headers: { ...auth(accessToken), 'Content-Type': 'application/json' },
    body: JSON.stringify(character),
  });
  const body: unknown = await res.json().catch(() => null);
  if (res.ok) return z.object({ id: z.uuid() }).parse(body);
  const failure = saveFailureSchema.safeParse(body);
  return failure.success ? failure.data : { error: 'failed' };
}

export async function deleteCharacter(apiUrl: string, accessToken: string, campaignId: string, characterId: string, fetchFn: typeof fetch = fetch): Promise<void> {
  const res = await fetchFn(`${charactersUrl(apiUrl, campaignId)}/${encodeURIComponent(characterId)}`, { method: 'DELETE', headers: auth(accessToken) });
  if (!res.ok) throw new ApiError(res.status);
}

// As contagens passam pelo RLS na API: o jogador conta só o que vê. O padrão cobre a API anterior.
const sessionSchema = z.object({
  id: z.uuid(),
  number: z.int(),
  playedOn: z.string().nullable(),
  notes: z.int().min(0).default(0),
  pending: z.int().min(0).default(0),
  approved: z.int().min(0).default(0),
});
export type Session = z.infer<typeof sessionSchema>;

const sessionsUrl = (apiUrl: string, campaignId: string) => `${apiUrl}/campaigns/${encodeURIComponent(campaignId)}/sessions`;

/** As sessões da campanha, da mais recente para a mais antiga. */
export async function fetchSessions(apiUrl: string, accessToken: string, campaignId: string, fetchFn: typeof fetch = fetch): Promise<Session[]> {
  const res = await fetchFn(sessionsUrl(apiUrl, campaignId), { headers: auth(accessToken) });
  if (!res.ok) throw new ApiError(res.status);
  return z.object({ sessions: z.array(sessionSchema) }).parse(await res.json()).sessions;
}

/** Cria uma sessão (só o mestre). Devolve o id, ou por que a API recusou. */
export async function createSession(
  apiUrl: string,
  accessToken: string,
  campaignId: string,
  input: { number: number; playedOn: string | null },
  fetchFn: typeof fetch = fetch,
): Promise<{ id: string } | { error: 'number_taken' | 'failed' }> {
  const res = await fetchFn(sessionsUrl(apiUrl, campaignId), {
    method: 'POST',
    headers: { ...auth(accessToken), 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (res.status === 409) return { error: 'number_taken' };
  if (!res.ok) return { error: 'failed' };
  return z.object({ id: z.uuid() }).parse(await res.json());
}

export async function deleteSession(apiUrl: string, accessToken: string, campaignId: string, sessionId: string, fetchFn: typeof fetch = fetch): Promise<void> {
  const res = await fetchFn(`${sessionsUrl(apiUrl, campaignId)}/${encodeURIComponent(sessionId)}`, { method: 'DELETE', headers: auth(accessToken) });
  if (!res.ok) throw new ApiError(res.status);
}

const detailsSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  kind: z.enum(['pc', 'npc']),
  visibility: z.enum(['public', 'gm_only']),
  ownedByMe: z.boolean(),
  sheet: z.unknown(),
  techniques: z.array(
    z.object({ id: z.uuid(), entryId: z.uuid(), name: z.string(), customName: z.string().nullable(), powerLevel: z.int().nullable() }),
  ),
});
export type CharacterDetails = z.infer<typeof detailsSchema>;

const changedTechniqueSchema = z.object({ name: z.string().nullable(), customName: z.string().nullable(), powerLevel: z.int().nullable() });
const changeSchema = z.object({
  id: z.uuid(),
  changedAt: z.string(),
  changedBy: z.string().nullable(),
  sessionNumber: z.int().nullable(),
  reason: z.string(),
  sheetBefore: z.unknown(),
  sheetAfter: z.unknown(),
  techniquesAdded: z.array(changedTechniqueSchema),
  techniquesRemoved: z.array(changedTechniqueSchema),
});
export type CharacterChange = z.infer<typeof changeSchema>;
export type ChangedTechnique = z.infer<typeof changedTechniqueSchema>;

const characterUrl = (apiUrl: string, campaignId: string, characterId: string) =>
  `${charactersUrl(apiUrl, campaignId)}/${encodeURIComponent(characterId)}`;

/** A ficha e as técnicas de um personagem. */
export async function fetchCharacter(apiUrl: string, accessToken: string, campaignId: string, characterId: string, fetchFn: typeof fetch = fetch): Promise<CharacterDetails> {
  const res = await fetchFn(characterUrl(apiUrl, campaignId, characterId), { headers: auth(accessToken) });
  if (!res.ok) throw new ApiError(res.status);
  return z.object({ character: detailsSchema }).parse(await res.json()).character;
}

/** O histórico de mudanças do personagem, da mais recente para a mais antiga. */
export async function fetchChanges(apiUrl: string, accessToken: string, campaignId: string, characterId: string, fetchFn: typeof fetch = fetch): Promise<CharacterChange[]> {
  const res = await fetchFn(`${characterUrl(apiUrl, campaignId, characterId)}/changes`, { headers: auth(accessToken) });
  if (!res.ok) throw new ApiError(res.status);
  return z.object({ changes: z.array(changeSchema) }).parse(await res.json()).changes;
}

export type NewChange = {
  sessionId: string | null;
  reason: string;
  sheet?: unknown;
  addTechniques: NewTechnique[];
  removeTechniqueIds: string[];
};

/** Por que a API não aplicou a mudança. */
export type ChangeFailure =
  | { error: 'invalid_sheet'; problems: string[] }
  | { error: 'rules_broken'; violations: { rule: string; message: string }[] }
  | { error: 'not_found' | 'invalid_change' | 'invalid_session' | 'failed' };

const changeFailureSchema = z.union([
  z.object({ error: z.literal('invalid_sheet'), problems: z.array(z.string()) }),
  z.object({ error: z.literal('rules_broken'), violations: z.array(z.object({ rule: z.string(), message: z.string() })) }),
  z.object({ error: z.enum(['not_found', 'invalid_change', 'invalid_session']) }),
]);

/** Aplica uma mudança no personagem (ADR-54). Devolve o id da mudança, ou por que a API recusou. */
export async function applyChange(
  apiUrl: string,
  accessToken: string,
  campaignId: string,
  characterId: string,
  change: NewChange,
  fetchFn: typeof fetch = fetch,
): Promise<{ id: string } | ChangeFailure> {
  const res = await fetchFn(`${characterUrl(apiUrl, campaignId, characterId)}/changes`, {
    method: 'POST',
    headers: { ...auth(accessToken), 'Content-Type': 'application/json' },
    body: JSON.stringify(change),
  });
  const body: unknown = await res.json().catch(() => null);
  if (res.ok) return z.object({ id: z.uuid() }).parse(body);
  const failure = changeFailureSchema.safeParse(body);
  return failure.success ? failure.data : { error: 'failed' };
}

const noteSchema = z.object({ id: z.uuid(), content: z.string(), createdAt: z.string(), author: z.string().nullable(), mine: z.boolean() });
export type Note = z.infer<typeof noteSchema>;

const notesUrl = (apiUrl: string, campaignId: string, sessionId: string) =>
  `${sessionsUrl(apiUrl, campaignId)}/${encodeURIComponent(sessionId)}/notes`;

/** As anotações da sessão que o usuário vê: o mestre vê todas; o jogador, só as que enviou (ADR-53). */
export async function fetchNotes(apiUrl: string, accessToken: string, campaignId: string, sessionId: string, fetchFn: typeof fetch = fetch): Promise<Note[]> {
  const res = await fetchFn(notesUrl(apiUrl, campaignId, sessionId), { headers: auth(accessToken) });
  if (!res.ok) throw new ApiError(res.status);
  return z.object({ notes: z.array(noteSchema) }).parse(await res.json()).notes;
}

/** Envia uma anotação em nome do usuário. Devolve o id, ou por que a API recusou. */
export async function createNote(
  apiUrl: string,
  accessToken: string,
  campaignId: string,
  sessionId: string,
  content: string,
  fetchFn: typeof fetch = fetch,
): Promise<{ id: string } | { error: 'forbidden' | 'not_found' | 'failed' }> {
  const res = await fetchFn(notesUrl(apiUrl, campaignId, sessionId), {
    method: 'POST',
    headers: { ...auth(accessToken), 'Content-Type': 'application/json' },
    body: JSON.stringify({ content }),
  });
  if (res.status === 403) return { error: 'forbidden' };
  if (res.status === 404) return { error: 'not_found' };
  if (!res.ok) return { error: 'failed' };
  return z.object({ id: z.uuid() }).parse(await res.json());
}

export async function deleteNote(apiUrl: string, accessToken: string, campaignId: string, noteId: string, fetchFn: typeof fetch = fetch): Promise<void> {
  const res = await fetchFn(`${apiUrl}/campaigns/${encodeURIComponent(campaignId)}/notes/${encodeURIComponent(noteId)}`, {
    method: 'DELETE',
    headers: auth(accessToken),
  });
  if (!res.ok) throw new ApiError(res.status);
}

const extractedSchema = z.object({
  summary: z.enum(['created', 'replaced', 'kept_approved', 'none']),
  events: z.array(
    z.object({ id: z.uuid(), description: z.string(), participants: z.array(z.string()), suggestedNames: z.array(z.string()) }),
  ),
});
export type Extracted = z.infer<typeof extractedSchema>;

/** Por que a extração não aconteceu: o que a tela precisa para explicar ao mestre. */
export type ExtractFailure =
  | 'not_configured'
  | 'provider_limit'
  | 'provider_unavailable'
  | 'provider_failed'
  | 'invalid_output'
  | 'forbidden'
  | 'not_found'
  | 'failed';

const extractFailureSchema = z.object({
  error: z.enum(['not_configured', 'provider_limit', 'provider_unavailable', 'provider_failed', 'invalid_output', 'forbidden', 'not_found']),
});

/** Pede a extração de uma anotação (só o mestre). Tudo o que voltar nasce proposto (ADR-22, ADR-33). */
export async function extractNote(
  apiUrl: string,
  accessToken: string,
  campaignId: string,
  noteId: string,
  fetchFn: typeof fetch = fetch,
): Promise<Extracted | { error: ExtractFailure }> {
  const res = await fetchFn(`${apiUrl}/campaigns/${encodeURIComponent(campaignId)}/notes/${encodeURIComponent(noteId)}/extract`, {
    method: 'POST',
    headers: auth(accessToken),
  });
  const body: unknown = await res.json().catch(() => null);
  if (res.ok) return extractedSchema.parse(body);
  const failure = extractFailureSchema.safeParse(body);
  return { error: failure.success ? failure.data.error : 'failed' };
}

const reviewStatus = z.enum(['proposed', 'approved', 'rejected']);
const recordSchema = z.object({
  summary: z.object({ content: z.string(), status: reviewStatus }).nullable(),
  events: z.array(
    z.object({
      id: z.uuid(),
      description: z.string(),
      status: reviewStatus,
      visibility: z.enum(['public', 'gm_only']),
      participants: z.array(z.object({ id: z.uuid(), name: z.string() })),
      suggestedNames: z.array(z.string()),
      sourceAuthor: z.string().nullable(),
    }),
  ),
});
export type SessionRecord = z.infer<typeof recordSchema>;
export type RecordEvent = SessionRecord['events'][number];

/**
 * O registro de uma sessão: o resumo e os eventos. O RLS decide o que vem: o mestre recebe as
 * propostas e as sugestões; o jogador, só o resumo aprovado e os eventos aprovados e públicos.
 */
export async function fetchRecord(apiUrl: string, accessToken: string, campaignId: string, sessionId: string, fetchFn: typeof fetch = fetch): Promise<SessionRecord> {
  const res = await fetchFn(`${sessionsUrl(apiUrl, campaignId)}/${encodeURIComponent(sessionId)}/record`, { headers: auth(accessToken) });
  if (!res.ok) throw new ApiError(res.status);
  return recordSchema.parse(await res.json());
}

/** Uma mudança da fila de aprovação. Lança ApiError quando a API recusa. */
async function review(apiUrl: string, accessToken: string, method: string, path: string, body: unknown, fetchFn: typeof fetch): Promise<Response> {
  const res = await fetchFn(`${apiUrl}${path}`, {
    method,
    headers: body === undefined ? auth(accessToken) : { ...auth(accessToken), 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!res.ok) throw new ApiError(res.status);
  return res;
}

const eventPath = (campaignId: string, eventId: string) => `/campaigns/${encodeURIComponent(campaignId)}/events/${encodeURIComponent(eventId)}`;
const summaryPath = (campaignId: string, sessionId: string) =>
  `/campaigns/${encodeURIComponent(campaignId)}/sessions/${encodeURIComponent(sessionId)}/summary`;

export type EventChange = { description?: string; visibility?: 'public' | 'gm_only'; status?: 'proposed' | 'approved' };
export type SummaryChange = { content?: string; status?: 'proposed' | 'approved' };

export async function updateEvent(apiUrl: string, accessToken: string, campaignId: string, eventId: string, change: EventChange, fetchFn: typeof fetch = fetch) {
  await review(apiUrl, accessToken, 'PATCH', eventPath(campaignId, eventId), change, fetchFn);
}

/** Descartar uma proposta a apaga (decisão do mestre da mesa). */
export async function deleteEvent(apiUrl: string, accessToken: string, campaignId: string, eventId: string, fetchFn: typeof fetch = fetch) {
  await review(apiUrl, accessToken, 'DELETE', eventPath(campaignId, eventId), undefined, fetchFn);
}

export async function addParticipant(apiUrl: string, accessToken: string, campaignId: string, eventId: string, characterId: string, fetchFn: typeof fetch = fetch) {
  await review(apiUrl, accessToken, 'POST', `${eventPath(campaignId, eventId)}/participants`, { characterId }, fetchFn);
}

export async function removeParticipant(apiUrl: string, accessToken: string, campaignId: string, eventId: string, characterId: string, fetchFn: typeof fetch = fetch) {
  await review(apiUrl, accessToken, 'DELETE', `${eventPath(campaignId, eventId)}/participants/${encodeURIComponent(characterId)}`, undefined, fetchFn);
}

/** Liga a sugestão a um personagem, ou cria um NPC público com o nome quando characterId é null. */
export async function resolveSuggestion(
  apiUrl: string,
  accessToken: string,
  campaignId: string,
  eventId: string,
  name: string,
  characterId: string | null,
  fetchFn: typeof fetch = fetch,
) {
  await review(apiUrl, accessToken, 'POST', `${eventPath(campaignId, eventId)}/suggestions/resolve`, { name, characterId }, fetchFn);
}

export async function discardSuggestion(apiUrl: string, accessToken: string, campaignId: string, eventId: string, name: string, fetchFn: typeof fetch = fetch) {
  await review(apiUrl, accessToken, 'POST', `${eventPath(campaignId, eventId)}/suggestions/discard`, { name }, fetchFn);
}

export async function updateSummary(apiUrl: string, accessToken: string, campaignId: string, sessionId: string, change: SummaryChange, fetchFn: typeof fetch = fetch) {
  await review(apiUrl, accessToken, 'PATCH', summaryPath(campaignId, sessionId), change, fetchFn);
}

export async function deleteSummary(apiUrl: string, accessToken: string, campaignId: string, sessionId: string, fetchFn: typeof fetch = fetch) {
  await review(apiUrl, accessToken, 'DELETE', summaryPath(campaignId, sessionId), undefined, fetchFn);
}

const rulingSchema = z.object({
  id: z.uuid(),
  question: z.string(),
  ruling: z.string(),
  entry: z.object({ id: z.uuid(), name: z.string(), source: z.string() }).nullable(),
  sessionNumber: z.int().nullable(),
  createdBy: z.string().nullable(),
  createdAt: z.string(),
});
export type Ruling = z.infer<typeof rulingSchema>;
export type NewRuling = { question: string; ruling: string; entryId: string | null; sessionId: string | null };

const rulingsUrl = (apiUrl: string, campaignId: string) => `${apiUrl}/campaigns/${encodeURIComponent(campaignId)}/rulings`;

/** As decisões do mestre da campanha, da mais recente para a mais antiga (ADR-35). */
export async function fetchRulings(apiUrl: string, accessToken: string, campaignId: string, fetchFn: typeof fetch = fetch): Promise<Ruling[]> {
  const res = await fetchFn(rulingsUrl(apiUrl, campaignId), { headers: auth(accessToken) });
  if (!res.ok) throw new ApiError(res.status);
  return z.object({ rulings: z.array(rulingSchema) }).parse(await res.json()).rulings;
}

/** Cadastra uma decisão (só o mestre). Devolve o id, ou por que a API recusou. */
export async function createRuling(
  apiUrl: string,
  accessToken: string,
  campaignId: string,
  ruling: NewRuling,
  fetchFn: typeof fetch = fetch,
): Promise<{ id: string } | { error: 'forbidden' | 'invalid_reference' | 'failed' }> {
  const res = await fetchFn(rulingsUrl(apiUrl, campaignId), {
    method: 'POST',
    headers: { ...auth(accessToken), 'Content-Type': 'application/json' },
    body: JSON.stringify(ruling),
  });
  const body: unknown = await res.json().catch(() => null);
  if (res.ok) return z.object({ id: z.uuid() }).parse(body);
  const failure = z.object({ error: z.enum(['forbidden', 'invalid_reference']) }).safeParse(body);
  return { error: failure.success ? failure.data.error : 'failed' };
}

export async function deleteRuling(apiUrl: string, accessToken: string, campaignId: string, rulingId: string, fetchFn: typeof fetch = fetch): Promise<void> {
  const res = await fetchFn(`${rulingsUrl(apiUrl, campaignId)}/${encodeURIComponent(rulingId)}`, { method: 'DELETE', headers: auth(accessToken) });
  if (!res.ok) throw new ApiError(res.status);
}
