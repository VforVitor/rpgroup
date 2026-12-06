import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';

type User = { id: string; accessToken: string };

export type Ruleset = { id: string; name: string };
export type Campaign = { id: string; name: string; role: 'gm' | 'player'; ruleset: string };
export type NewCampaign = { name: string; rulesetId: string };

/** Sistemas de regras disponíveis para uma campanha nova. */
export type ListRulesets = (user: User) => Promise<Ruleset[]>;
/** Campanhas de que o usuário participa, com o papel dele em cada uma (ADR-06). */
export type ListCampaigns = (user: User) => Promise<Campaign[]>;
/** Cria a campanha com quem chamou como mestre. Sistema inexistente não é erro do servidor. */
export type CreateCampaign = (user: User, input: NewCampaign) => Promise<{ id: string } | { error: 'unknown_ruleset' }>;

// Todas as implementações consultam com o JWT do usuário: o RLS decide o que ele vê, e nunca
// a service_role (ADR-13).
function clientAs(supabaseUrl: string, publishableKey: string, accessToken: string) {
  return createClient(supabaseUrl, publishableKey, { accessToken: () => Promise.resolve(accessToken) });
}

const rulesetSchema = z.object({ id: z.uuid(), name: z.string() });

export function supabaseListRulesets(supabaseUrl: string, publishableKey: string): ListRulesets {
  return async ({ accessToken }) => {
    const response = await clientAs(supabaseUrl, publishableKey, accessToken)
      .from('rulesets')
      .select('id, name')
      .order('name');
    if (response.error) throw new Error(`Falha ao listar os sistemas: ${response.error.code}`);
    const rows: unknown = response.data;
    return z.array(rulesetSchema).parse(rows);
  };
}

const membershipSchema = z.object({
  role: z.enum(['gm', 'player']),
  campaign: z.object({ id: z.uuid(), name: z.string(), ruleset: z.object({ name: z.string() }) }),
});

export function supabaseListCampaigns(supabaseUrl: string, publishableKey: string): ListCampaigns {
  return async ({ id, accessToken }) => {
    // O RLS mostra todos os membros das campanhas do usuário; o filtro fica só com as linhas dele.
    const response = await clientAs(supabaseUrl, publishableKey, accessToken)
      .from('campaign_members')
      .select('role, campaign:campaigns (id, name, ruleset:rulesets (name))')
      .eq('user_id', id);
    if (response.error) throw new Error(`Falha ao listar as campanhas: ${response.error.code}`);
    const rows: unknown = response.data;
    return z
      .array(membershipSchema)
      .parse(rows)
      .map(({ role, campaign }) => ({ id: campaign.id, name: campaign.name, role, ruleset: campaign.ruleset.name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  };
}

/** Violação de chave estrangeira: o sistema de regras não existe. */
const FOREIGN_KEY_VIOLATION = '23503';

export function supabaseCreateCampaign(supabaseUrl: string, publishableKey: string): CreateCampaign {
  return async ({ accessToken }, { name, rulesetId }) => {
    // public.create_campaign cria a campanha e o mestre na mesma transação (ADR-43).
    const response = await clientAs(supabaseUrl, publishableKey, accessToken).rpc('create_campaign', {
      p_name: name,
      p_ruleset_id: rulesetId,
    });
    if (response.error?.code === FOREIGN_KEY_VIOLATION) return { error: 'unknown_ruleset' };
    if (response.error) throw new Error(`Falha ao criar a campanha: ${response.error.code}`);
    const id: unknown = response.data;
    return { id: z.uuid().parse(id) };
  };
}
