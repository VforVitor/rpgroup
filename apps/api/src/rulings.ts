import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';

type User = { id: string; accessToken: string };

/**
 * Decisões do mestre (ADR-35). Todos os membros da campanha leem; só o mestre cadastra e apaga,
 * sem editar. Tudo com o JWT de quem pede: o RLS decide.
 */

export type Ruling = {
  id: string;
  question: string;
  ruling: string;
  entry: { id: string; name: string; source: string } | null;
  sessionNumber: number | null;
  createdBy: string | null;
  createdAt: string;
};

export type NewRuling = { question: string; ruling: string; entryId: string | null; sessionId: string | null };

/** Uma decisão ligada a uma entrada, como aparece na busca do livro: com o nome da campanha. */
export type EntryRuling = { entryId: string; campaign: string; question: string; ruling: string };

export type RulingsStore = {
  list: (user: User, campaignId: string) => Promise<Ruling[]>;
  /** forbidden: não é o mestre. invalid_reference: entrada de outro sistema ou sessão de outra campanha. */
  create: (user: User, campaignId: string, input: NewRuling) => Promise<{ id: string } | { error: 'not_found' | 'forbidden' | 'invalid_reference' }>;
  remove: (user: User, campaignId: string, rulingId: string) => Promise<boolean>;
  /** As decisões ligadas às entradas, nas campanhas de que o usuário participa (RLS). */
  forEntries: (user: User, entryIds: string[]) => Promise<EntryRuling[]>;
};

function clientAs(supabaseUrl: string, publishableKey: string, accessToken: string) {
  return createClient(supabaseUrl, publishableKey, { accessToken: () => Promise.resolve(accessToken) });
}

const INSUFFICIENT_PRIVILEGE = '42501';
const FOREIGN_KEY_VIOLATION = '23503';

const rulingRow = z.object({
  id: z.uuid(),
  question: z.string(),
  ruling: z.string(),
  created_at: z.string(),
  entry: z.object({ id: z.uuid(), name: z.string(), source: z.string() }).nullable(),
  session: z.object({ number: z.int() }).nullable(),
  author: z.object({ display_name: z.string() }).nullable(),
});

export function supabaseRulingsStore(supabaseUrl: string, publishableKey: string): RulingsStore {
  const as = (accessToken: string) => clientAs(supabaseUrl, publishableKey, accessToken);
  return {
    async list({ accessToken }, campaignId) {
      const response = await as(accessToken)
        .from('campaign_rulings')
        .select(
          'id, question, ruling, created_at, entry:rule_entries (id, name, source), session:sessions (number), ' +
            'author:profiles!campaign_rulings_created_by_fkey (display_name)',
        )
        .eq('campaign_id', campaignId)
        .order('created_at', { ascending: false });
      if (response.error) throw new Error(`Falha ao listar as decisões: ${response.error.code}`);
      const rows: unknown = response.data;
      return z
        .array(rulingRow)
        .parse(rows)
        .map((r) => ({
          id: r.id,
          question: r.question,
          ruling: r.ruling,
          entry: r.entry,
          sessionNumber: r.session?.number ?? null,
          // O perfil de quem cadastrou pode não estar visível (RLS de profiles); a tela mostra "o mestre".
          createdBy: r.author?.display_name ?? null,
          createdAt: r.created_at,
        }));
    },

    async create({ accessToken }, campaignId, input) {
      const client = as(accessToken);
      // O sistema de regras da campanha vai junto: as chaves compostas conferem a entrada (ADR-42).
      const campaign = await client.from('campaigns').select('ruleset_id').eq('id', campaignId).maybeSingle();
      if (campaign.error) throw new Error(`Falha ao ler a campanha: ${campaign.error.code}`);
      const row: unknown = campaign.data;
      if (row === null) return { error: 'not_found' };
      const rulesetId = z.object({ ruleset_id: z.uuid() }).parse(row).ruleset_id;

      const response = await client
        .from('campaign_rulings')
        .insert({
          campaign_id: campaignId,
          ruleset_id: rulesetId,
          entry_id: input.entryId,
          session_id: input.sessionId,
          question: input.question,
          ruling: input.ruling,
        })
        .select('id')
        .single();
      if (response.error?.code === INSUFFICIENT_PRIVILEGE) return { error: 'forbidden' };
      if (response.error?.code === FOREIGN_KEY_VIOLATION) return { error: 'invalid_reference' };
      if (response.error) throw new Error(`Falha ao cadastrar a decisão: ${response.error.code}`);
      const created: unknown = response.data;
      return { id: z.object({ id: z.uuid() }).parse(created).id };
    },

    async remove({ accessToken }, campaignId, rulingId) {
      const response = await as(accessToken)
        .from('campaign_rulings')
        .delete()
        .eq('id', rulingId)
        .eq('campaign_id', campaignId)
        .select('id');
      if (response.error) throw new Error(`Falha ao apagar a decisão: ${response.error.code}`);
      const rows: unknown = response.data;
      return z.array(z.unknown()).parse(rows).length > 0;
    },

    async forEntries({ accessToken }, entryIds) {
      if (entryIds.length === 0) return [];
      const response = await as(accessToken)
        .from('campaign_rulings')
        .select('entry_id, question, ruling, campaign:campaigns (name)')
        .in('entry_id', entryIds)
        .order('created_at', { ascending: false });
      if (response.error) throw new Error(`Falha ao ler as decisões das entradas: ${response.error.code}`);
      const rows: unknown = response.data;
      return z
        .array(z.object({ entry_id: z.uuid(), question: z.string(), ruling: z.string(), campaign: z.object({ name: z.string() }) }))
        .parse(rows)
        .map((r) => ({ entryId: r.entry_id, campaign: r.campaign.name, question: r.question, ruling: r.ruling }));
    },
  };
}
