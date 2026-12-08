import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';

type User = { id: string; accessToken: string };

/**
 * O registro de uma sessão e a fila de aprovação do mestre (Fase 3, passo 3f). Tudo com o JWT de
 * quem pede: o RLS decide o que cada um vê e o que cada um muda. O mestre vê as propostas, as
 * sugestões de NPC e de quem veio cada anotação; o jogador vê só o resumo aprovado e os eventos
 * aprovados e públicos, sem os participantes que ele não pode ver.
 */

export type RecordEvent = {
  id: string;
  description: string;
  status: 'proposed' | 'approved' | 'rejected';
  visibility: 'public' | 'gm_only';
  participants: { id: string; name: string }[];
  suggestedNames: string[];
  /** Quem escreveu a anotação de onde o evento saiu, quando o usuário vê a anotação. */
  sourceAuthor: string | null;
};

export type SessionRecord = {
  summary: { content: string; status: 'proposed' | 'approved' | 'rejected' } | null;
  events: RecordEvent[];
};

export type EventChange = { description?: string; visibility?: 'public' | 'gm_only'; status?: 'proposed' | 'approved' };
export type SummaryChange = { content?: string; status?: 'proposed' | 'approved' };

/** false quando não havia o que mudar ou o RLS não deixou. */
export type ReviewStore = {
  getRecord: (user: User, campaignId: string, sessionId: string) => Promise<SessionRecord>;
  updateEvent: (user: User, campaignId: string, eventId: string, change: EventChange) => Promise<boolean>;
  deleteEvent: (user: User, campaignId: string, eventId: string) => Promise<boolean>;
  addParticipant: (user: User, campaignId: string, eventId: string, characterId: string) => Promise<boolean>;
  removeParticipant: (user: User, campaignId: string, eventId: string, characterId: string) => Promise<boolean>;
  /** Liga a sugestão a um personagem, ou cria um NPC público com o nome (resolve_suggestion). */
  resolveSuggestion: (user: User, eventId: string, name: string, characterId: string | null) => Promise<{ characterId: string } | null>;
  discardSuggestion: (user: User, campaignId: string, eventId: string, name: string) => Promise<boolean>;
  updateSummary: (user: User, campaignId: string, sessionId: string, change: SummaryChange) => Promise<boolean>;
  deleteSummary: (user: User, campaignId: string, sessionId: string) => Promise<boolean>;
};

function clientAs(supabaseUrl: string, publishableKey: string, accessToken: string) {
  return createClient(supabaseUrl, publishableKey, { accessToken: () => Promise.resolve(accessToken) });
}

const INSUFFICIENT_PRIVILEGE = '42501';
const FOREIGN_KEY_VIOLATION = '23503';
const UNIQUE_VIOLATION = '23505';

const status = z.enum(['proposed', 'approved', 'rejected']);

const eventRow = z.object({
  id: z.uuid(),
  description: z.string(),
  status,
  visibility: z.enum(['public', 'gm_only']),
  source: z.object({ author: z.object({ display_name: z.string() }).nullable() }).nullable(),
  participants: z.array(z.object({ character: z.object({ id: z.uuid(), name: z.string() }).nullable() })),
  suggestions: z.array(z.object({ name: z.string() })),
});

const affected = (rows: unknown) => z.array(z.unknown()).parse(rows).length > 0;

export function supabaseReviewStore(supabaseUrl: string, publishableKey: string): ReviewStore {
  const as = (accessToken: string) => clientAs(supabaseUrl, publishableKey, accessToken);
  return {
    async getRecord({ accessToken }, campaignId, sessionId) {
      const client = as(accessToken);
      const [events, summary] = await Promise.all([
        client
          .from('session_events')
          .select(
            'id, description, status, visibility, ' +
              'source:campaign_documents (author:profiles!campaign_documents_created_by_fkey (display_name)), ' +
              'participants:event_participants (character:characters (id, name)), ' +
              'suggestions:event_suggested_participants (name)',
          )
          .eq('campaign_id', campaignId)
          .eq('session_id', sessionId)
          .order('created_at', { ascending: true })
          .order('id', { ascending: true }),
        client.from('session_summaries').select('content, status').eq('campaign_id', campaignId).eq('session_id', sessionId).maybeSingle(),
      ]);
      // Só o código do erro: o texto dos eventos e do resumo nunca vai para os logs.
      if (events.error) throw new Error(`Falha ao ler os eventos: ${events.error.code}`);
      if (summary.error) throw new Error(`Falha ao ler o resumo: ${summary.error.code}`);
      const eventRows: unknown = events.data;
      const summaryRow: unknown = summary.data;
      return {
        summary: summaryRow === null ? null : z.object({ content: z.string(), status }).parse(summaryRow),
        events: z
          .array(eventRow)
          .parse(eventRows)
          .map((e) => ({
            id: e.id,
            description: e.description,
            status: e.status,
            visibility: e.visibility,
            // Um participante que o usuário não vê (NPC oculto) nem chega: o RLS de event_participants o
            // esconde. O filtro abaixo cobre o personagem que sumiu da resposta embutida.
            participants: e.participants.flatMap((p) => (p.character ? [p.character] : [])).sort((a, b) => a.name.localeCompare(b.name)),
            suggestedNames: e.suggestions.map((s) => s.name).sort((a, b) => a.localeCompare(b)),
            sourceAuthor: e.source?.author?.display_name ?? null,
          })),
      };
    },

    async updateEvent({ accessToken }, campaignId, eventId, change) {
      const response = await as(accessToken).from('session_events').update(change).eq('id', eventId).eq('campaign_id', campaignId).select('id');
      if (response.error?.code === INSUFFICIENT_PRIVILEGE) return false;
      if (response.error) throw new Error(`Falha ao alterar o evento: ${response.error.code}`);
      return affected(response.data);
    },

    async deleteEvent({ accessToken }, campaignId, eventId) {
      const response = await as(accessToken).from('session_events').delete().eq('id', eventId).eq('campaign_id', campaignId).select('id');
      if (response.error) throw new Error(`Falha ao apagar o evento: ${response.error.code}`);
      return affected(response.data);
    },

    async addParticipant({ accessToken }, campaignId, eventId, characterId) {
      const response = await as(accessToken)
        .from('event_participants')
        .insert({ event_id: eventId, character_id: characterId, campaign_id: campaignId });
      // Já participa: o resultado é o mesmo que o mestre pediu.
      if (response.error?.code === UNIQUE_VIOLATION) return true;
      // Sem permissão, ou evento ou personagem de outra campanha (ADR-42).
      if (response.error?.code === INSUFFICIENT_PRIVILEGE || response.error?.code === FOREIGN_KEY_VIOLATION) return false;
      if (response.error) throw new Error(`Falha ao ligar o participante: ${response.error.code}`);
      return true;
    },

    async removeParticipant({ accessToken }, campaignId, eventId, characterId) {
      const response = await as(accessToken)
        .from('event_participants')
        .delete()
        .eq('event_id', eventId)
        .eq('character_id', characterId)
        .eq('campaign_id', campaignId)
        .select('event_id');
      if (response.error) throw new Error(`Falha ao desligar o participante: ${response.error.code}`);
      return affected(response.data);
    },

    async resolveSuggestion({ accessToken }, eventId, name, characterId) {
      const response = await as(accessToken).rpc('resolve_suggestion', { p_event_id: eventId, p_name: name, p_character_id: characterId });
      if (response.error?.code === INSUFFICIENT_PRIVILEGE || response.error?.code === FOREIGN_KEY_VIOLATION) return null;
      if (response.error) throw new Error(`Falha ao resolver a sugestão: ${response.error.code}`);
      const id: unknown = response.data;
      return { characterId: z.uuid().parse(id) };
    },

    async discardSuggestion({ accessToken }, campaignId, eventId, name) {
      const response = await as(accessToken)
        .from('event_suggested_participants')
        .delete()
        .eq('event_id', eventId)
        .eq('name', name)
        .eq('campaign_id', campaignId)
        .select('name');
      if (response.error) throw new Error(`Falha ao descartar a sugestão: ${response.error.code}`);
      return affected(response.data);
    },

    async updateSummary({ accessToken }, campaignId, sessionId, change) {
      const response = await as(accessToken)
        .from('session_summaries')
        .update(change)
        .eq('session_id', sessionId)
        .eq('campaign_id', campaignId)
        .select('session_id');
      if (response.error?.code === INSUFFICIENT_PRIVILEGE) return false;
      if (response.error) throw new Error(`Falha ao alterar o resumo: ${response.error.code}`);
      return affected(response.data);
    },

    async deleteSummary({ accessToken }, campaignId, sessionId) {
      const response = await as(accessToken)
        .from('session_summaries')
        .delete()
        .eq('session_id', sessionId)
        .eq('campaign_id', campaignId)
        .select('session_id');
      if (response.error) throw new Error(`Falha ao apagar o resumo: ${response.error.code}`);
      return affected(response.data);
    },
  };
}
