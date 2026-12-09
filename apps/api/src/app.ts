import { randomUUID } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { HTTPException } from 'hono/http-exception';
import { requireUser, type AuthVariables } from './auth.ts';
import type { CreateCampaign, ListCampaigns, ListRulesets } from './campaigns.ts';
import type { CreateInvite, JoinCampaign, ListInvites, RevokeInvite } from './invites.ts';
import type { ApplyChange, CreateCharacter, DeleteCharacter, GetCampaignRuleset, GetCharacter, ListChanges, ListCharacters, CharacterSummary } from './characters.ts';
import { buildMessages, matchParticipants, parseExtraction } from './extraction.ts';
import type { ExtractionStore } from './extraction-store.ts';
import type { ChatClient } from './llm.ts';
import type { CreateNote, DeleteNote, ListNotes } from './notes.ts';
import type { ReviewStore } from './review.ts';
import type { RulingsStore } from './rulings.ts';
import type { CreateSession, DeleteSession, ListSessions } from './sessions.ts';
import { systemFor } from './systems/index.ts';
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
  listRulesets: ListRulesets;
  listCampaigns: ListCampaigns;
  createCampaign: CreateCampaign;
  createInvite: CreateInvite;
  listInvites: ListInvites;
  revokeInvite: RevokeInvite;
  joinCampaign: JoinCampaign;
  getCampaignRuleset: GetCampaignRuleset;
  createCharacter: CreateCharacter;
  listCharacters: ListCharacters;
  deleteCharacter: DeleteCharacter;
  getCharacter: GetCharacter;
  applyChange: ApplyChange;
  listChanges: ListChanges;
  listSessions: ListSessions;
  createSession: CreateSession;
  deleteSession: DeleteSession;
  listNotes: ListNotes;
  createNote: CreateNote;
  deleteNote: DeleteNote;
  /** O provedor de LLM da extração (ADR-52), ou null quando não está configurado. */
  llm: ChatClient | null;
  extraction: ExtractionStore;
  review: ReviewStore;
  rulings: RulingsStore;
  /** O código que delimita os dados no prompt; muda a cada chamada. Injetável para os testes. */
  newBoundary?: () => string;
  /** Diz se uma origem de navegador pode chamar a API (CORS). Ver `origins.ts`. */
  isAllowedOrigin: (origin: string) => boolean;
  /** Commit publicado, ou null fora do Render. */
  commit: string | null;
};

/** A consulta da busca: sem espaços nas pontas, de 1 a 100 caracteres. */
const searchQuery = z.string().trim().min(1).max(100);

/** Uma campanha nova: o nome segue o limite da tabela (1 a 120 caracteres sem as pontas). */
const newCampaign = z.strictObject({ name: z.string().trim().min(1).max(120), rulesetId: z.uuid() });

/** O código de um convite, como o usuário digitou ou colou (ADR-50). */
const joinBody = z.strictObject({ code: z.string().trim().min(1).max(64) });

const id = z.uuid();

/** Uma sessão nova: o número na campanha e, se houver, a data em que foi jogada (AAAA-MM-DD). */
const sessionBody = z.strictObject({
  number: z.int().min(1).max(9999),
  playedOn: z.iso.date().nullable().default(null),
});

/** Uma técnica do personagem: a entrada do livro, o nome que ele deu, o nível do poder e notas. */
const techniqueBody = z.strictObject({
  entryId: z.uuid(),
  customName: z.string().trim().max(120).optional(),
  powerLevel: z.int().min(1).max(20).optional(),
  notes: z.string().trim().max(2000).optional(),
});

/** Um personagem novo. A ficha é validada pelo módulo do sistema da campanha. PC é sempre público. */
const characterBody = z
  .strictObject({
    name: z.string().trim().min(1).max(120),
    kind: z.enum(['pc', 'npc']),
    visibility: z.enum(['public', 'gm_only']).default('public'),
    sheet: z.unknown().optional(),
    techniques: z.array(techniqueBody).max(100).default([]),
  })
  .refine((c) => c.kind === 'npc' || c.visibility === 'public')
  .refine((c) => c.kind === 'npc' || (c.sheet !== undefined && c.sheet !== null));

/**
 * Uma mudança no personagem (ADR-54): a ficha nova inteira, as técnicas que entram e as que saem.
 * O motivo é obrigatório; a sessão, opcional. Uma mudança precisa mudar alguma coisa.
 */
const changeBody = z
  .strictObject({
    sessionId: id.nullable().default(null),
    reason: z.string().trim().min(1).max(500),
    sheet: z.unknown().optional(),
    addTechniques: z.array(techniqueBody).max(100).default([]),
    removeTechniqueIds: z.array(id).max(100).default([]),
  })
  .refine((c) => (c.sheet !== undefined && c.sheet !== null) || c.addTechniques.length > 0 || c.removeTechniqueIds.length > 0);

/** Uma anotação de sessão: de 1 a 20 mil caracteres sem as pontas, o mesmo limite da tabela. */
const noteBody = z.strictObject({ content: z.string().trim().min(1).max(20000) });

/**
 * 20 mil caracteres cabem em 128 KB mesmo no pior caso do JSON (cada caractere escapado como
 * \uXXXX); maior que isso é recusado antes de ler.
 */
const MAX_NOTE_BYTES = 128 * 1024;

/**
 * A revisão de um evento pelo mestre: o texto, a visibilidade e a aprovação. "rejected" não entra:
 * descartar apaga a proposta (decisão do mestre da mesa, dezembro de 2026).
 */
const eventChangeBody = z
  .strictObject({
    description: z.string().trim().min(1).max(2000).optional(),
    visibility: z.enum(['public', 'gm_only']).optional(),
    status: z.enum(['proposed', 'approved']).optional(),
  })
  .refine((c) => Object.keys(c).length > 0);

/** A revisão do resumo: o texto e a aprovação. */
const summaryChangeBody = z
  .strictObject({
    content: z.string().trim().min(1).max(20000).optional(),
    status: z.enum(['proposed', 'approved']).optional(),
  })
  .refine((c) => Object.keys(c).length > 0);

/** Um participante novo de um evento. */
const participantBody = z.strictObject({ characterId: z.uuid() });

/** Uma sugestão de NPC: o nome como está na sugestão e, para ligar a quem já existe, o personagem. */
const suggestionBody = z.strictObject({ name: z.string().min(1).max(120), characterId: z.uuid().nullable().default(null) });
const discardSuggestionBody = z.strictObject({ name: z.string().min(1).max(120) });

/**
 * Uma decisão do mestre (ADR-35): a pergunta, a decisão e, se houver, a entrada do livro e a
 * sessão. Os limites são os da tabela.
 */
const rulingBody = z.strictObject({
  question: z.string().trim().min(1).max(500),
  ruling: z.string().trim().min(1).max(4000),
  entryId: z.uuid().nullable().default(null),
  sessionId: z.uuid().nullable().default(null),
});

/** Ficha e técnicas de um personagem cabem com folga em 64 KB. */
const MAX_CHARACTER_BYTES = 64 * 1024;

/** O corpo de uma campanha nova cabe com folga em 4 KB; maior que isso é recusado antes de ler. */
const MAX_BODY_BYTES = 4 * 1024;

export function createApp(deps: AppDeps) {
  const app = new Hono<{ Variables: AuthVariables }>();

  // O token vai no cabeçalho Authorization, não em cookie: sem credenciais no CORS.
  app.use('*', cors({ origin: (origin) => (deps.isAllowedOrigin(origin) ? origin : null), allowMethods: ['GET', 'POST', 'PATCH', 'DELETE'], allowHeaders: ['Authorization', 'Content-Type'], maxAge: 600 }));

  // O commit já é público (repositório aberto); o smoke test usa para saber se a versão nova entrou.
  const auth = requireUser({ keys: deps.keys, issuer: deps.issuer });

  app.get('/health', (c) => c.json({ status: 'ok', commit: deps.commit }));

  app.get('/me', auth, async (c) => {
    const user = c.get('user');
    const profile = await deps.getOwnProfile(user);
    if (!profile) return c.json({ error: 'not_found' }, 404);
    return c.json({ id: profile.id, displayName: profile.display_name });
  });

  // Busca direta no livro, sem LLM (docs/arquitetura.md, 6.1).
  app.get('/rules/search', auth, async (c) => {
    const query = searchQuery.safeParse(c.req.query('q'));
    if (!query.success) return c.json({ error: 'invalid_query' }, 400);
    const user = c.get('user');
    const results = await deps.searchRules(user, query.data);
    // As decisões do mestre ligadas a cada entrada, nas campanhas do usuário (ADR-35): dentro da
    // campanha, prevalecem sobre o texto do livro. O RLS decide quais ele vê.
    const rulings = await deps.rulings.forEntries(user, results.map((r) => r.id));
    return c.json({
      results: results.map((r) => ({
        ...r,
        rulings: rulings.filter((ru) => ru.entryId === r.id).map(({ campaign, question, ruling }) => ({ campaign, question, ruling })),
      })),
    });
  });

  app.get('/rulesets', auth, async (c) => c.json({ rulesets: await deps.listRulesets(c.get('user')) }));

  app.get('/campaigns', auth, async (c) => c.json({ campaigns: await deps.listCampaigns(c.get('user')) }));

  app.post(
    '/campaigns',
    auth,
    bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => c.json({ error: 'invalid_body' }, 413) }),
    async (c) => {
      let body: unknown;
      try {
        body = await c.req.json();
      } catch {
        return c.json({ error: 'invalid_body' }, 400);
      }
      const input = newCampaign.safeParse(body);
      if (!input.success) return c.json({ error: 'invalid_body' }, 400);
      const result = await deps.createCampaign(c.get('user'), input.data);
      if ('error' in result) return c.json({ error: result.error }, 400);
      return c.json({ id: result.id }, 201);
    },
  );

  const limitBody = bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => c.json({ error: 'invalid_body' }, 413) });

  // Convites (ADR-50). Só o mestre gera, lista e revoga; o RLS decide.
  app.post('/campaigns/:campaignId/invites', auth, async (c) => {
    const campaignId = id.safeParse(c.req.param('campaignId'));
    if (!campaignId.success) return c.json({ error: 'not_found' }, 404);
    const result = await deps.createInvite(c.get('user'), campaignId.data);
    if ('error' in result) return c.json({ error: result.error }, 403);
    return c.json(result, 201);
  });

  app.get('/campaigns/:campaignId/invites', auth, async (c) => {
    const campaignId = id.safeParse(c.req.param('campaignId'));
    if (!campaignId.success) return c.json({ error: 'not_found' }, 404);
    return c.json({ invites: await deps.listInvites(c.get('user'), campaignId.data) });
  });

  app.delete('/campaigns/:campaignId/invites/:inviteId', auth, async (c) => {
    const campaignId = id.safeParse(c.req.param('campaignId'));
    const inviteId = id.safeParse(c.req.param('inviteId'));
    if (!campaignId.success || !inviteId.success) return c.json({ error: 'not_found' }, 404);
    const revoked = await deps.revokeInvite(c.get('user'), campaignId.data, inviteId.data);
    return revoked ? c.body(null, 204) : c.json({ error: 'not_found' }, 404);
  });

  // Entrar com o código: o código nunca vai para os logs.
  app.post('/campaigns/join', auth, limitBody, async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'invalid_body' }, 400);
    }
    const input = joinBody.safeParse(body);
    if (!input.success) return c.json({ error: 'invalid_body' }, 400);
    const result = await deps.joinCampaign(c.get('user'), input.data.code);
    if ('error' in result) return c.json({ error: result.error }, 400);
    return c.json(result);
  });

  // Personagens (Fase 2, passo 8). A ficha é validada pelo módulo do sistema da campanha, e uma
  // regra de criação quebrada impede o salvamento; divergências nos totais escritos não impedem,
  // porque só o estado é guardado e o app recalcula os totais (ADR-31, ADR-51).
  const limitCharacter = bodyLimit({ maxSize: MAX_CHARACTER_BYTES, onError: (c) => c.json({ error: 'invalid_body' }, 413) });

  async function readJson(c: { req: { json: () => Promise<unknown> } }): Promise<{ ok: true; body: unknown } | { ok: false }> {
    try {
      return { ok: true, body: await c.req.json() };
    } catch {
      return { ok: false };
    }
  }

  app.post('/campaigns/:campaignId/characters/validate', auth, limitCharacter, async (c) => {
    const campaignId = id.safeParse(c.req.param('campaignId'));
    if (!campaignId.success) return c.json({ error: 'not_found' }, 404);
    const read = await readJson(c);
    if (!read.ok) return c.json({ error: 'invalid_body' }, 400);
    const ruleset = await deps.getCampaignRuleset(c.get('user'), campaignId.data);
    if (ruleset === null) return c.json({ error: 'not_found' }, 404);
    const system = systemFor(ruleset);
    if (!system) return c.json({ error: 'unsupported_ruleset' }, 422);
    const result = system.validateSheet(read.body);
    return c.json(result.ok ? { ok: true, report: result.report } : result);
  });

  app.post('/campaigns/:campaignId/characters', auth, limitCharacter, async (c) => {
    const campaignId = id.safeParse(c.req.param('campaignId'));
    if (!campaignId.success) return c.json({ error: 'not_found' }, 404);
    const read = await readJson(c);
    if (!read.ok) return c.json({ error: 'invalid_body' }, 400);
    const input = characterBody.safeParse(read.body);
    if (!input.success) return c.json({ error: 'invalid_body' }, 400);
    const user = c.get('user');
    const ruleset = await deps.getCampaignRuleset(user, campaignId.data);
    if (ruleset === null) return c.json({ error: 'not_found' }, 404);
    const system = systemFor(ruleset);
    if (!system) return c.json({ error: 'unsupported_ruleset' }, 422);

    let sheet: unknown = null;
    if (input.data.sheet !== undefined && input.data.sheet !== null) {
      const validation = system.validateSheet(input.data.sheet);
      if (!validation.ok) return c.json({ error: 'invalid_sheet', problems: validation.problems }, 400);
      if (validation.report.violations.length > 0) {
        return c.json({ error: 'rules_broken', violations: validation.report.violations }, 422);
      }
      sheet = validation.stored;
    }

    const { kind, name, visibility, techniques } = input.data;
    const result = await deps.createCharacter(user, {
      campaignId: campaignId.data,
      kind,
      // O PC é de quem salva (ADR-49); NPC não tem dono.
      ownerUserId: kind === 'pc' ? user.id : null,
      name,
      visibility,
      sheet,
      techniques,
    });
    if ('error' in result) return c.json({ error: result.error }, result.error === 'forbidden' ? 403 : 400);
    return c.json(result, 201);
  });

  app.get('/campaigns/:campaignId/characters/:characterId', auth, async (c) => {
    const campaignId = id.safeParse(c.req.param('campaignId'));
    const characterId = id.safeParse(c.req.param('characterId'));
    if (!campaignId.success || !characterId.success) return c.json({ error: 'not_found' }, 404);
    const character = await deps.getCharacter(c.get('user'), campaignId.data, characterId.data);
    return character ? c.json({ character }) : c.json({ error: 'not_found' }, 404);
  });

  app.get('/campaigns/:campaignId/characters/:characterId/changes', auth, async (c) => {
    const campaignId = id.safeParse(c.req.param('campaignId'));
    const characterId = id.safeParse(c.req.param('characterId'));
    if (!campaignId.success || !characterId.success) return c.json({ error: 'not_found' }, 404);
    return c.json({ changes: await deps.listChanges(c.get('user'), campaignId.data, characterId.data) });
  });

  // O jogador aplica a mudança no próprio personagem, sem aprovação (ADR-54). A ficha nova passa
  // pelo módulo do sistema, e uma regra quebrada impede a mudança, como ao salvar (ADR-51).
  app.post('/campaigns/:campaignId/characters/:characterId/changes', auth, limitCharacter, async (c) => {
    const campaignId = id.safeParse(c.req.param('campaignId'));
    const characterId = id.safeParse(c.req.param('characterId'));
    if (!campaignId.success || !characterId.success) return c.json({ error: 'not_found' }, 404);
    const read = await readJson(c);
    if (!read.ok) return c.json({ error: 'invalid_body' }, 400);
    const input = changeBody.safeParse(read.body);
    if (!input.success) return c.json({ error: 'invalid_body' }, 400);
    const user = c.get('user');
    const ruleset = await deps.getCampaignRuleset(user, campaignId.data);
    if (ruleset === null) return c.json({ error: 'not_found' }, 404);
    const system = systemFor(ruleset);
    if (!system) return c.json({ error: 'unsupported_ruleset' }, 422);

    let sheet: unknown = null;
    if (input.data.sheet !== undefined && input.data.sheet !== null) {
      const validation = system.validateSheet(input.data.sheet);
      if (!validation.ok) return c.json({ error: 'invalid_sheet', problems: validation.problems }, 400);
      if (validation.report.violations.length > 0) {
        return c.json({ error: 'rules_broken', violations: validation.report.violations }, 422);
      }
      sheet = validation.stored;
    }

    const result = await deps.applyChange(user, characterId.data, {
      sessionId: input.data.sessionId,
      reason: input.data.reason,
      sheet,
      addTechniques: input.data.addTechniques,
      removeTechniqueIds: input.data.removeTechniqueIds,
    });
    if ('error' in result) return c.json({ error: result.error }, result.error === 'not_found' ? 404 : 400);
    return c.json(result, 201);
  });

  app.get('/campaigns/:campaignId/characters', auth, async (c) => {
    const campaignId = id.safeParse(c.req.param('campaignId'));
    if (!campaignId.success) return c.json({ error: 'not_found' }, 404);
    const user = c.get('user');
    const [listed, ruleset] = await Promise.all([deps.listCharacters(user, campaignId.data), deps.getCampaignRuleset(user, campaignId.data)]);
    // A ficha não vai inteira na lista: só os números de destaque, que o módulo do sistema calcula.
    const system = ruleset === null ? undefined : systemFor(ruleset);
    const characters: CharacterSummary[] = listed.map(({ sheet, ...character }) => ({
      ...character,
      // Sem ficha, ou com uma ficha que o módulo não reconhece, o summarize devolve null.
      stats: system === undefined ? null : system.summarize(sheet),
    }));
    return c.json({ characters });
  });

  app.delete('/campaigns/:campaignId/characters/:characterId', auth, async (c) => {
    const campaignId = id.safeParse(c.req.param('campaignId'));
    const characterId = id.safeParse(c.req.param('characterId'));
    if (!campaignId.success || !characterId.success) return c.json({ error: 'not_found' }, 404);
    const deleted = await deps.deleteCharacter(c.get('user'), campaignId.data, characterId.data);
    return deleted ? c.body(null, 204) : c.json({ error: 'not_found' }, 404);
  });

  // Sessões (Fase 3, passo 3a). Todos os membros veem; só o mestre cria e apaga (RLS).
  app.get('/campaigns/:campaignId/sessions', auth, async (c) => {
    const campaignId = id.safeParse(c.req.param('campaignId'));
    if (!campaignId.success) return c.json({ error: 'not_found' }, 404);
    return c.json({ sessions: await deps.listSessions(c.get('user'), campaignId.data) });
  });

  app.post('/campaigns/:campaignId/sessions', auth, limitBody, async (c) => {
    const campaignId = id.safeParse(c.req.param('campaignId'));
    if (!campaignId.success) return c.json({ error: 'not_found' }, 404);
    const read = await readJson(c);
    if (!read.ok) return c.json({ error: 'invalid_body' }, 400);
    const input = sessionBody.safeParse(read.body);
    if (!input.success) return c.json({ error: 'invalid_body' }, 400);
    const result = await deps.createSession(c.get('user'), campaignId.data, input.data);
    if ('error' in result) return c.json({ error: result.error }, result.error === 'forbidden' ? 403 : 409);
    return c.json(result, 201);
  });

  app.delete('/campaigns/:campaignId/sessions/:sessionId', auth, async (c) => {
    const campaignId = id.safeParse(c.req.param('campaignId'));
    const sessionId = id.safeParse(c.req.param('sessionId'));
    if (!campaignId.success || !sessionId.success) return c.json({ error: 'not_found' }, 404);
    const deleted = await deps.deleteSession(c.get('user'), campaignId.data, sessionId.data);
    return deleted ? c.body(null, 204) : c.json({ error: 'not_found' }, 404);
  });

  // Anotações de sessão (ADR-53). Qualquer membro envia; o jogador vê e apaga só as que enviou, e
  // o mestre vê e apaga todas (RLS). Não há edição. O conteúdo nunca vai para os logs.
  const limitNote = bodyLimit({ maxSize: MAX_NOTE_BYTES, onError: (c) => c.json({ error: 'invalid_body' }, 413) });

  app.get('/campaigns/:campaignId/sessions/:sessionId/notes', auth, async (c) => {
    const campaignId = id.safeParse(c.req.param('campaignId'));
    const sessionId = id.safeParse(c.req.param('sessionId'));
    if (!campaignId.success || !sessionId.success) return c.json({ error: 'not_found' }, 404);
    return c.json({ notes: await deps.listNotes(c.get('user'), campaignId.data, sessionId.data) });
  });

  app.post('/campaigns/:campaignId/sessions/:sessionId/notes', auth, limitNote, async (c) => {
    const campaignId = id.safeParse(c.req.param('campaignId'));
    const sessionId = id.safeParse(c.req.param('sessionId'));
    if (!campaignId.success || !sessionId.success) return c.json({ error: 'not_found' }, 404);
    const read = await readJson(c);
    if (!read.ok) return c.json({ error: 'invalid_body' }, 400);
    const input = noteBody.safeParse(read.body);
    if (!input.success) return c.json({ error: 'invalid_body' }, 400);
    const result = await deps.createNote(c.get('user'), campaignId.data, sessionId.data, input.data.content);
    if ('error' in result) return c.json({ error: result.error }, result.error === 'forbidden' ? 403 : 404);
    return c.json(result, 201);
  });

  app.delete('/campaigns/:campaignId/notes/:noteId', auth, async (c) => {
    const campaignId = id.safeParse(c.req.param('campaignId'));
    const noteId = id.safeParse(c.req.param('noteId'));
    if (!campaignId.success || !noteId.success) return c.json({ error: 'not_found' }, 404);
    const deleted = await deps.deleteNote(c.get('user'), campaignId.data, noteId.data);
    return deleted ? c.body(null, 204) : c.json({ error: 'not_found' }, 404);
  });

  // Extração de uma anotação (ADR-22, ADR-52, ADR-53). Só o mestre pede, e a gravação roda com o
  // JWT dele. Tudo nasce proposto, e os eventos nascem ocultos (ADR-33). Uma falha do provedor
  // não perde a anotação e não é repetida sozinha: o mestre tenta de novo quando quiser. O log
  // registra ids, tokens, duração e o resultado, nunca o texto.
  const newBoundary = deps.newBoundary ?? (() => randomUUID().replaceAll('-', ''));
  const PROVIDER_ERRORS = {
    rate_limited: { status: 429, error: 'provider_limit' },
    unavailable: { status: 503, error: 'provider_unavailable' },
    failed: { status: 502, error: 'provider_failed' },
  } as const;

  app.post('/campaigns/:campaignId/notes/:noteId/extract', auth, limitBody, async (c) => {
    const campaignId = id.safeParse(c.req.param('campaignId'));
    const noteId = id.safeParse(c.req.param('noteId'));
    if (!campaignId.success || !noteId.success) return c.json({ error: 'not_found' }, 404);
    if (deps.llm === null) return c.json({ error: 'not_configured' }, 503);
    const llm = deps.llm;
    const user = c.get('user');

    const role = await deps.extraction.getRole(user, campaignId.data);
    if (role === null) return c.json({ error: 'not_found' }, 404);
    if (role !== 'gm') return c.json({ error: 'forbidden' }, 403);
    const note = await deps.extraction.getNote(user, campaignId.data, noteId.data);
    if (note === null) return c.json({ error: 'not_found' }, 404);
    const characters = await deps.extraction.listCharacters(user, campaignId.data);

    const started = performance.now();
    const result = await llm.complete(buildMessages(note, characters.map((ch) => ch.name), newBoundary()));
    const log = (outcome: string, extra: Record<string, unknown> = {}) => {
      console.info(JSON.stringify({
        level: 'info',
        event: 'extraction',
        campaignId: campaignId.data,
        noteId: noteId.data,
        model: llm.model,
        outcome,
        durationMs: Math.round(performance.now() - started),
        ...(result.ok ? { promptTokens: result.usage.promptTokens, completionTokens: result.usage.completionTokens } : {}),
        ...extra,
      }));
    };

    if (!result.ok) {
      const { status, error } = PROVIDER_ERRORS[result.error];
      log(error);
      return c.json({ error }, status);
    }
    const extraction = parseExtraction(result.content);
    if (extraction === null) {
      log('invalid_output');
      return c.json({ error: 'invalid_output' }, 502);
    }

    const events = matchParticipants(extraction.events, characters);
    const saved = await deps.extraction.save(user, noteId.data, extraction.summary, events);
    if ('error' in saved) {
      log('not_found');
      return c.json({ error: 'not_found' }, 404);
    }
    log('saved', { events: events.length, suggestions: events.reduce((n, e) => n + e.suggestedNames.length, 0), summary: saved.summary });

    const nameOf = new Map(characters.map((ch) => [ch.id, ch.name]));
    return c.json(
      {
        summary: saved.summary,
        events: events.map((e, index) => ({
          id: saved.eventIds[index],
          description: e.description,
          participants: e.characterIds.map((characterId) => nameOf.get(characterId)),
          suggestedNames: e.suggestedNames,
        })),
      },
      201,
    );
  });

  // Registro da sessão e fila de aprovação (Fase 3, passo 3f). Todos os membros leem o registro;
  // o RLS mostra ao jogador só o resumo aprovado e os eventos aprovados e públicos. Só o mestre
  // revisa: para os outros, o RLS não deixa mudar nada, e a resposta é 404.
  app.get('/campaigns/:campaignId/sessions/:sessionId/record', auth, async (c) => {
    const campaignId = id.safeParse(c.req.param('campaignId'));
    const sessionId = id.safeParse(c.req.param('sessionId'));
    if (!campaignId.success || !sessionId.success) return c.json({ error: 'not_found' }, 404);
    return c.json(await deps.review.getRecord(c.get('user'), campaignId.data, sessionId.data));
  });

  const done = (c: Context, ok: boolean) => (ok ? c.body(null, 204) : c.json({ error: 'not_found' }, 404));

  app.patch('/campaigns/:campaignId/events/:eventId', auth, limitNote, async (c) => {
    const campaignId = id.safeParse(c.req.param('campaignId'));
    const eventId = id.safeParse(c.req.param('eventId'));
    if (!campaignId.success || !eventId.success) return c.json({ error: 'not_found' }, 404);
    const read = await readJson(c);
    const input = read.ok ? eventChangeBody.safeParse(read.body) : null;
    if (!input?.success) return c.json({ error: 'invalid_body' }, 400);
    return done(c, await deps.review.updateEvent(c.get('user'), campaignId.data, eventId.data, input.data));
  });

  app.delete('/campaigns/:campaignId/events/:eventId', auth, async (c) => {
    const campaignId = id.safeParse(c.req.param('campaignId'));
    const eventId = id.safeParse(c.req.param('eventId'));
    if (!campaignId.success || !eventId.success) return c.json({ error: 'not_found' }, 404);
    return done(c, await deps.review.deleteEvent(c.get('user'), campaignId.data, eventId.data));
  });

  app.post('/campaigns/:campaignId/events/:eventId/participants', auth, limitBody, async (c) => {
    const campaignId = id.safeParse(c.req.param('campaignId'));
    const eventId = id.safeParse(c.req.param('eventId'));
    if (!campaignId.success || !eventId.success) return c.json({ error: 'not_found' }, 404);
    const read = await readJson(c);
    const input = read.ok ? participantBody.safeParse(read.body) : null;
    if (!input?.success) return c.json({ error: 'invalid_body' }, 400);
    return done(c, await deps.review.addParticipant(c.get('user'), campaignId.data, eventId.data, input.data.characterId));
  });

  app.delete('/campaigns/:campaignId/events/:eventId/participants/:characterId', auth, async (c) => {
    const campaignId = id.safeParse(c.req.param('campaignId'));
    const eventId = id.safeParse(c.req.param('eventId'));
    const characterId = id.safeParse(c.req.param('characterId'));
    if (!campaignId.success || !eventId.success || !characterId.success) return c.json({ error: 'not_found' }, 404);
    return done(c, await deps.review.removeParticipant(c.get('user'), campaignId.data, eventId.data, characterId.data));
  });

  app.post('/campaigns/:campaignId/events/:eventId/suggestions/resolve', auth, limitBody, async (c) => {
    const campaignId = id.safeParse(c.req.param('campaignId'));
    const eventId = id.safeParse(c.req.param('eventId'));
    if (!campaignId.success || !eventId.success) return c.json({ error: 'not_found' }, 404);
    const read = await readJson(c);
    const input = read.ok ? suggestionBody.safeParse(read.body) : null;
    if (!input?.success) return c.json({ error: 'invalid_body' }, 400);
    const result = await deps.review.resolveSuggestion(c.get('user'), eventId.data, input.data.name, input.data.characterId);
    return result ? c.json(result, 201) : c.json({ error: 'not_found' }, 404);
  });

  app.post('/campaigns/:campaignId/events/:eventId/suggestions/discard', auth, limitBody, async (c) => {
    const campaignId = id.safeParse(c.req.param('campaignId'));
    const eventId = id.safeParse(c.req.param('eventId'));
    if (!campaignId.success || !eventId.success) return c.json({ error: 'not_found' }, 404);
    const read = await readJson(c);
    const input = read.ok ? discardSuggestionBody.safeParse(read.body) : null;
    if (!input?.success) return c.json({ error: 'invalid_body' }, 400);
    return done(c, await deps.review.discardSuggestion(c.get('user'), campaignId.data, eventId.data, input.data.name));
  });

  app.patch('/campaigns/:campaignId/sessions/:sessionId/summary', auth, limitNote, async (c) => {
    const campaignId = id.safeParse(c.req.param('campaignId'));
    const sessionId = id.safeParse(c.req.param('sessionId'));
    if (!campaignId.success || !sessionId.success) return c.json({ error: 'not_found' }, 404);
    const read = await readJson(c);
    const input = read.ok ? summaryChangeBody.safeParse(read.body) : null;
    if (!input?.success) return c.json({ error: 'invalid_body' }, 400);
    return done(c, await deps.review.updateSummary(c.get('user'), campaignId.data, sessionId.data, input.data));
  });

  app.delete('/campaigns/:campaignId/sessions/:sessionId/summary', auth, async (c) => {
    const campaignId = id.safeParse(c.req.param('campaignId'));
    const sessionId = id.safeParse(c.req.param('sessionId'));
    if (!campaignId.success || !sessionId.success) return c.json({ error: 'not_found' }, 404);
    return done(c, await deps.review.deleteSummary(c.get('user'), campaignId.data, sessionId.data));
  });

  // Decisões do mestre (ADR-35). Todos os membros leem; só o mestre cadastra e apaga (RLS).
  app.get('/campaigns/:campaignId/rulings', auth, async (c) => {
    const campaignId = id.safeParse(c.req.param('campaignId'));
    if (!campaignId.success) return c.json({ error: 'not_found' }, 404);
    return c.json({ rulings: await deps.rulings.list(c.get('user'), campaignId.data) });
  });

  // 4.500 caracteres cabem em 32 KB mesmo no pior caso do JSON (cada caractere escapado como \uXXXX).
  const limitRuling = bodyLimit({ maxSize: 32 * 1024, onError: (c) => c.json({ error: 'invalid_body' }, 413) });

  app.post('/campaigns/:campaignId/rulings', auth, limitRuling, async (c) => {
    const campaignId = id.safeParse(c.req.param('campaignId'));
    if (!campaignId.success) return c.json({ error: 'not_found' }, 404);
    const read = await readJson(c);
    const input = read.ok ? rulingBody.safeParse(read.body) : null;
    if (!input?.success) return c.json({ error: 'invalid_body' }, 400);
    const result = await deps.rulings.create(c.get('user'), campaignId.data, input.data);
    if ('error' in result) {
      const status = { not_found: 404, forbidden: 403, invalid_reference: 400 } as const;
      return c.json({ error: result.error }, status[result.error]);
    }
    return c.json(result, 201);
  });

  app.delete('/campaigns/:campaignId/rulings/:rulingId', auth, async (c) => {
    const campaignId = id.safeParse(c.req.param('campaignId'));
    const rulingId = id.safeParse(c.req.param('rulingId'));
    if (!campaignId.success || !rulingId.success) return c.json({ error: 'not_found' }, 404);
    const deleted = await deps.rulings.remove(c.get('user'), campaignId.data, rulingId.data);
    return deleted ? c.body(null, 204) : c.json({ error: 'not_found' }, 404);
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
