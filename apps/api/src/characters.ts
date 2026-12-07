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
};

/** O nome do sistema de regras da campanha, ou null se o usuário não participa dela (RLS). */
export type GetCampaignRuleset = (user: User, campaignId: string) => Promise<string | null>;
/** Salva personagem e técnicas numa transação (ADR-51); o RLS decide se o usuário pode. */
export type CreateCharacter = (user: User, input: NewCharacter) => Promise<{ id: string } | { error: 'forbidden' | 'invalid_technique' }>;
/** Os personagens da campanha que o usuário vê (o RLS esconde os NPCs ocultos dos jogadores). */
export type ListCharacters = (user: User, campaignId: string) => Promise<CharacterSummary[]>;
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
  techniques: z.array(
    z.object({ custom_name: z.string().nullable(), power_level: z.int().nullable(), entry: z.object({ name: z.string() }) }),
  ),
});

export function supabaseListCharacters(supabaseUrl: string, publishableKey: string): ListCharacters {
  return async ({ id: userId, accessToken }, campaignId) => {
    const response = await clientAs(supabaseUrl, publishableKey, accessToken)
      .from('characters')
      .select('id, name, kind, visibility, owner_user_id, techniques:character_techniques (custom_name, power_level, entry:rule_entries (name))')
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
