import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { MatchedEvent } from './extraction.ts';

type User = { id: string; accessToken: string };

/** O que a extração lê e grava no banco, sempre com o JWT de quem pediu (ADR-13, ADR-53). */
export type ExtractionStore = {
  /** O papel do usuário na campanha, ou null se ele não participa. */
  getRole: (user: User, campaignId: string) => Promise<'gm' | 'player' | null>;
  /** O texto da anotação, ou null se ela não existe nesta campanha ou o usuário não a vê (RLS). */
  getNote: (user: User, campaignId: string, noteId: string) => Promise<string | null>;
  /** Os personagens que o usuário vê na campanha: para o mestre, todos, inclusive os ocultos. */
  listCharacters: (user: User, campaignId: string) => Promise<{ id: string; name: string }[]>;
  /** Grava eventos, participantes, sugestões e resumo numa transação (save_extraction). */
  save: (
    user: User,
    noteId: string,
    summary: string,
    events: MatchedEvent[],
  ) => Promise<{ eventIds: string[]; summary: SummaryOutcome } | { error: 'not_found' }>;
};

export type SummaryOutcome = 'created' | 'replaced' | 'kept_approved' | 'none';

function clientAs(supabaseUrl: string, publishableKey: string, accessToken: string) {
  return createClient(supabaseUrl, publishableKey, { accessToken: () => Promise.resolve(accessToken) });
}

const INSUFFICIENT_PRIVILEGE = '42501';

const savedSchema = z.object({
  eventIds: z.array(z.uuid()),
  summary: z.enum(['created', 'replaced', 'kept_approved', 'none']),
});

export function supabaseExtractionStore(supabaseUrl: string, publishableKey: string): ExtractionStore {
  return {
    async getRole({ id: userId, accessToken }, campaignId) {
      const response = await clientAs(supabaseUrl, publishableKey, accessToken)
        .from('campaign_members')
        .select('role')
        .eq('campaign_id', campaignId)
        .eq('user_id', userId)
        .maybeSingle();
      if (response.error) throw new Error(`Falha ao ler o papel na campanha: ${response.error.code}`);
      const row: unknown = response.data;
      return row === null ? null : z.object({ role: z.enum(['gm', 'player']) }).parse(row).role;
    },

    async getNote({ accessToken }, campaignId, noteId) {
      const response = await clientAs(supabaseUrl, publishableKey, accessToken)
        .from('campaign_documents')
        .select('content')
        .eq('id', noteId)
        .eq('campaign_id', campaignId)
        .maybeSingle();
      // Só o código do erro: o texto da anotação nunca vai para os logs.
      if (response.error) throw new Error(`Falha ao ler a anotação: ${response.error.code}`);
      const row: unknown = response.data;
      return row === null ? null : z.object({ content: z.string() }).parse(row).content;
    },

    async listCharacters({ accessToken }, campaignId) {
      const response = await clientAs(supabaseUrl, publishableKey, accessToken)
        .from('characters')
        .select('id, name')
        .eq('campaign_id', campaignId)
        .order('name');
      if (response.error) throw new Error(`Falha ao listar os personagens: ${response.error.code}`);
      const rows: unknown = response.data;
      return z.array(z.object({ id: z.uuid(), name: z.string() })).parse(rows);
    },

    async save({ accessToken }, noteId, summary, events) {
      const response = await clientAs(supabaseUrl, publishableKey, accessToken).rpc('save_extraction', {
        p_document_id: noteId,
        p_summary: summary,
        p_events: events,
      });
      if (response.error?.code === INSUFFICIENT_PRIVILEGE) return { error: 'not_found' };
      if (response.error) throw new Error(`Falha ao gravar a extração: ${response.error.code}`);
      const saved: unknown = response.data;
      return savedSchema.parse(saved);
    },
  };
}
