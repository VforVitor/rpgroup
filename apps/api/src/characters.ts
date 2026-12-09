import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';

type User = { id: string; accessToken: string };

export type TechniqueInput = { entryId: string; customName?: string; powerLevel?: number; notes?: string };
export type NewCharacter = {
  campaignId: string;
  kind: 'pc' | 'npc';
  ownerUserId: string | null;
  name: string;
  visibility: 'public' | 'gm_only';
  sheet: unknown;
  techniques: TechniqueInput[];
};
export type CharacterSummary = {
  id: string;
  name: string;
  kind: 'pc' | 'npc';
  visibility: 'public' | 'gm_only';
  ownedByMe: boolean;
  techniques: { name: string; customName: string | null; powerLevel: number | null }[];
  /** Os números de destaque da ficha, calculados pelo módulo do sistema; null sem ficha. */
  stats: { label: string; value: number }[] | null;
};
/** Como o banco devolve o personagem para a lista: com a ficha, que a rota resume. */
export type ListedCharacter = Omit<CharacterSummary, 'stats'> & { sheet: unknown };

/** O nome do sistema de regras da campanha, ou null se o usuário não participa dela (RLS). */
export type GetCampaignRuleset = (user: User, campaignId: string) => Promise<string | null>;
/** Salva personagem e técnicas numa transação (ADR-51); o RLS decide se o usuário pode. */
export type CreateCharacter = (user: User, input: NewCharacter) => Promise<{ id: string } | { error: 'forbidden' | 'invalid_technique' }>;
/** Os personagens da campanha que o usuário vê (o RLS esconde os NPCs ocultos dos jogadores). */
export type ListCharacters = (user: User, campaignId: string) => Promise<ListedCharacter[]>;
/** Apaga um personagem; false quando não havia o que apagar ou o RLS não deixou. */
export type DeleteCharacter = (user: User, campaignId: string, characterId: string) => Promise<boolean>;

// Consultas com o JWT do usuário; nunca a service_role (ADR-13).
function clientAs(supabaseUrl: string, publishableKey: string, accessToken: string) {
  return createClient(supabaseUrl, publishableKey, { accessToken: () => Promise.resolve(accessToken) });
}

const INSUFFICIENT_PRIVILEGE = '42501';
const INVALID_PARAMETER = '22023';

export function supabaseGetCampaignRuleset(supabaseUrl: string, publishableKey: string): GetCampaignRuleset {
  return async ({ accessToken }, campaignId) => {
    const response = await clientAs(supabaseUrl, publishableKey, accessToken)
      .from('campaigns')
      .select('ruleset:rulesets (name)')
      .eq('id', campaignId)
      .maybeSingle();
    if (response.error) throw new Error(`Falha ao ler a campanha: ${response.error.code}`);
    const row: unknown = response.data;
    return row === null ? null : z.object({ ruleset: z.object({ name: z.string() }) }).parse(row).ruleset.name;
  };
}

export function supabaseCreateCharacter(supabaseUrl: string, publishableKey: string): CreateCharacter {
  return async ({ accessToken }, input) => {
    const response = await clientAs(supabaseUrl, publishableKey, accessToken).rpc('create_character', {
      p_campaign_id: input.campaignId,
      p_kind: input.kind,
      p_owner_user_id: input.ownerUserId,
      p_name: input.name,
      p_visibility: input.visibility,
      p_sheet: input.sheet,
      p_techniques: input.techniques,
    });
    if (response.error?.code === INSUFFICIENT_PRIVILEGE) return { error: 'forbidden' };
    if (response.error?.code === INVALID_PARAMETER) return { error: 'invalid_technique' };
    if (response.error) throw new Error(`Falha ao salvar o personagem: ${response.error.code}`);
    const id: unknown = response.data;
    return { id: z.uuid().parse(id) };
  };
}

const characterRow = z.object({
  id: z.uuid(),
  name: z.string(),
  kind: z.enum(['pc', 'npc']),
  visibility: z.enum(['public', 'gm_only']),
  owner_user_id: z.uuid().nullable(),
  sheet: z.unknown(),
  techniques: z.array(
    z.object({ custom_name: z.string().nullable(), power_level: z.int().nullable(), entry: z.object({ name: z.string() }) }),
  ),
});

export function supabaseListCharacters(supabaseUrl: string, publishableKey: string): ListCharacters {
  return async ({ id: userId, accessToken }, campaignId) => {
    const response = await clientAs(supabaseUrl, publishableKey, accessToken)
      .from('characters')
      .select('id, name, kind, visibility, owner_user_id, sheet, techniques:character_techniques (custom_name, power_level, entry:rule_entries (name))')
      .eq('campaign_id', campaignId)
      .order('name');
    if (response.error) throw new Error(`Falha ao listar os personagens: ${response.error.code}`);
    const rows: unknown = response.data;
    return z
      .array(characterRow)
      .parse(rows)
      .map((r) => ({
        id: r.id,
        name: r.name,
        kind: r.kind,
        visibility: r.visibility,
        ownedByMe: r.owner_user_id === userId,
        techniques: r.techniques.map((t) => ({ name: t.entry.name, customName: t.custom_name, powerLevel: t.power_level })),
        sheet: r.sheet ?? null,
      }));
  };
}

export function supabaseDeleteCharacter(supabaseUrl: string, publishableKey: string): DeleteCharacter {
  return async ({ accessToken }, campaignId, characterId) => {
    const response = await clientAs(supabaseUrl, publishableKey, accessToken)
      .from('characters')
      .delete()
      .eq('id', characterId)
      .eq('campaign_id', campaignId)
      .select('id');
    if (response.error) throw new Error(`Falha ao apagar o personagem: ${response.error.code}`);
    const rows: unknown = response.data;
    return z.array(z.object({ id: z.uuid() })).parse(rows).length > 0;
  };
}

export type CharacterDetails = {
  id: string;
  name: string;
  kind: 'pc' | 'npc';
  visibility: 'public' | 'gm_only';
  ownedByMe: boolean;
  sheet: unknown;
  techniques: { id: string; entryId: string; name: string; customName: string | null; powerLevel: number | null }[];
};

/** Uma técnica que entrou ou saiu, com o nome da entrada do livro (null se o usuário não a vê). */
export type ChangedTechnique = { name: string | null; customName: string | null; powerLevel: number | null };

export type CharacterChange = {
  id: string;
  changedAt: string;
  changedBy: string | null;
  sessionNumber: number | null;
  reason: string;
  /** A ficha antes e depois; os dois null quando a mudança não mexeu na ficha. */
  sheetBefore: unknown;
  sheetAfter: unknown;
  techniquesAdded: ChangedTechnique[];
  techniquesRemoved: ChangedTechnique[];
};

export type NewChange = {
  sessionId: string | null;
  reason: string;
  sheet: unknown;
  addTechniques: TechniqueInput[];
  removeTechniqueIds: string[];
};

/** A ficha e as técnicas de um personagem que o usuário vê, ou null (RLS). */
export type GetCharacter = (user: User, campaignId: string, characterId: string) => Promise<CharacterDetails | null>;
/** Aplica uma mudança e grava o histórico numa transação (ADR-54). */
export type ApplyChange = (
  user: User,
  characterId: string,
  input: NewChange,
) => Promise<{ id: string } | { error: 'not_found' | 'invalid_change' | 'invalid_session' }>;
/** O histórico do personagem, do mais recente para o mais antigo. */
export type ListChanges = (user: User, campaignId: string, characterId: string) => Promise<CharacterChange[]>;

const FOREIGN_KEY_VIOLATION = '23503';

const detailsRow = z.object({
  id: z.uuid(),
  name: z.string(),
  kind: z.enum(['pc', 'npc']),
  visibility: z.enum(['public', 'gm_only']),
  owner_user_id: z.uuid().nullable(),
  sheet: z.unknown(),
  techniques: z.array(
    z.object({
      id: z.uuid(),
      entry_id: z.uuid(),
      custom_name: z.string().nullable(),
      power_level: z.int().nullable(),
      entry: z.object({ name: z.string() }),
    }),
  ),
});

export function supabaseGetCharacter(supabaseUrl: string, publishableKey: string): GetCharacter {
  return async ({ id: userId, accessToken }, campaignId, characterId) => {
    const response = await clientAs(supabaseUrl, publishableKey, accessToken)
      .from('characters')
      .select('id, name, kind, visibility, owner_user_id, sheet, techniques:character_techniques (id, entry_id, custom_name, power_level, entry:rule_entries (name))')
      .eq('id', characterId)
      .eq('campaign_id', campaignId)
      .maybeSingle();
    if (response.error) throw new Error(`Falha ao ler o personagem: ${response.error.code}`);
    const raw: unknown = response.data;
    if (raw === null) return null;
    const row = detailsRow.parse(raw);
    return {
      id: row.id,
      name: row.name,
      kind: row.kind,
      visibility: row.visibility,
      ownedByMe: row.owner_user_id === userId,
      sheet: row.sheet ?? null,
      techniques: row.techniques.map((t) => ({
        id: t.id,
        entryId: t.entry_id,
        name: t.entry.name,
        customName: t.custom_name,
        powerLevel: t.power_level,
      })),
    };
  };
}

export function supabaseApplyChange(supabaseUrl: string, publishableKey: string): ApplyChange {
  return async ({ accessToken }, characterId, input) => {
    const response = await clientAs(supabaseUrl, publishableKey, accessToken).rpc('apply_character_change', {
      p_character_id: characterId,
      p_session_id: input.sessionId,
      p_reason: input.reason,
      p_sheet: input.sheet,
      p_add_techniques: input.addTechniques,
      p_remove_technique_ids: input.removeTechniqueIds,
    });
    // A função dá o mesmo erro para quem não pode e para o personagem que não existe.
    if (response.error?.code === INSUFFICIENT_PRIVILEGE) return { error: 'not_found' };
    if (response.error?.code === INVALID_PARAMETER) return { error: 'invalid_change' };
    if (response.error?.code === FOREIGN_KEY_VIOLATION) return { error: 'invalid_session' };
    if (response.error) throw new Error(`Falha ao aplicar a mudança: ${response.error.code}`);
    const id: unknown = response.data;
    return { id: z.uuid().parse(id) };
  };
}

const recordedTechnique = z.object({ entryId: z.uuid(), customName: z.string().nullable(), powerLevel: z.int().nullable() });

/** O que apply_character_change grava em "change". */
const recordedChange = z.object({
  sheetBefore: z.unknown(),
  sheetAfter: z.unknown(),
  techniquesAdded: z.array(recordedTechnique),
  techniquesRemoved: z.array(recordedTechnique),
});

const changeRow = z.object({
  id: z.uuid(),
  changed_at: z.string(),
  reason: z.string(),
  change: recordedChange,
  changer: z.object({ display_name: z.string() }).nullable(),
  session: z.object({ number: z.int() }).nullable(),
});

export function supabaseListChanges(supabaseUrl: string, publishableKey: string): ListChanges {
  return async ({ accessToken }, campaignId, characterId) => {
    const client = clientAs(supabaseUrl, publishableKey, accessToken);
    const response = await client
      .from('character_changes')
      .select('id, changed_at, reason, change, changer:profiles!character_changes_changed_by_fkey (display_name), session:sessions (number)')
      .eq('character_id', characterId)
      .eq('campaign_id', campaignId)
      .order('changed_at', { ascending: false });
    if (response.error) throw new Error(`Falha ao ler o histórico: ${response.error.code}`);
    const rows: unknown = response.data;
    const changes = z.array(changeRow).parse(rows);

    // O histórico guarda só o id da entrada; o nome vem do livro, numa consulta só.
    const entryIds = [...new Set(changes.flatMap((r) => [...r.change.techniquesAdded, ...r.change.techniquesRemoved].map((t) => t.entryId)))];
    const names = new Map<string, string>();
    if (entryIds.length > 0) {
      const entries = await client.from('rule_entries').select('id, name').in('id', entryIds);
      if (entries.error) throw new Error(`Falha ao ler as técnicas do histórico: ${entries.error.code}`);
      const found: unknown = entries.data;
      for (const e of z.array(z.object({ id: z.uuid(), name: z.string() })).parse(found)) names.set(e.id, e.name);
    }
    const named = (list: z.infer<typeof recordedTechnique>[]) =>
      list.map((t) => ({ name: names.get(t.entryId) ?? null, customName: t.customName, powerLevel: t.powerLevel }));

    return changes.map((r) => ({
      id: r.id,
      changedAt: r.changed_at,
      // O perfil de quem mudou pode não estar visível (RLS de profiles); a tela mostra "alguém".
      changedBy: r.changer?.display_name ?? null,
      sessionNumber: r.session?.number ?? null,
      reason: r.reason,
      sheetBefore: r.change.sheetBefore ?? null,
      sheetAfter: r.change.sheetAfter ?? null,
      techniquesAdded: named(r.change.techniquesAdded),
      techniquesRemoved: named(r.change.techniquesRemoved),
    }));
  };
}
