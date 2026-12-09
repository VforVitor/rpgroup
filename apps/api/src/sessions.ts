import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';

type User = { id: string; accessToken: string };

/**
 * Uma sessão, com o que há nela para quem pergunta. As contagens passam pelo RLS: o jogador conta
 * só as anotações que enviou e só os eventos aprovados e visíveis; as propostas, só o mestre vê.
 */
export type Session = {
  id: string;
  number: number;
  playedOn: string | null;
  /** Anotações que o usuário vê na sessão. */
  notes: number;
  /** O que espera a aprovação do mestre: eventos propostos e o resumo proposto. */
  pending: number;
  /** Eventos aprovados que o usuário vê. */
  approved: number;
};
export type NewSession = { number: number; playedOn: string | null };

/** As sessões da campanha, da mais recente para a mais antiga; vazio para quem não é membro (RLS). */
export type ListSessions = (user: User, campaignId: string) => Promise<Session[]>;
/** Cria uma sessão; só o mestre consegue (RLS). O número é único na campanha. */
export type CreateSession = (
  user: User,
  campaignId: string,
  input: NewSession,
) => Promise<{ id: string } | { error: 'forbidden' | 'number_taken' }>;
/** Apaga uma sessão; false quando não havia o que apagar ou o RLS não deixou. */
export type DeleteSession = (user: User, campaignId: string, sessionId: string) => Promise<boolean>;

// Consultas com o JWT do usuário; nunca a service_role (ADR-13).
function clientAs(supabaseUrl: string, publishableKey: string, accessToken: string) {
  return createClient(supabaseUrl, publishableKey, { accessToken: () => Promise.resolve(accessToken) });
}

const INSUFFICIENT_PRIVILEGE = '42501';
const UNIQUE_VIOLATION = '23505';

const count = z.array(z.object({ count: z.int() })).transform((rows) => rows[0]?.count ?? 0);
const rowSchema = z.object({
  id: z.uuid(),
  number: z.int(),
  played_on: z.string().nullable(),
  notes: count,
  proposed: count,
  approved: count,
  // Uma sessão tem no máximo um resumo: o PostgREST devolve o objeto, ou null.
  summary: z.object({ status: z.enum(['proposed', 'approved']) }).nullable(),
});

export function supabaseListSessions(supabaseUrl: string, publishableKey: string): ListSessions {
  return async ({ accessToken }, campaignId) => {
    const response = await clientAs(supabaseUrl, publishableKey, accessToken)
      .from('sessions')
      // As contagens vêm na mesma consulta (PostgREST), cada uma filtrada pelo RLS de quem pergunta.
      .select(
        'id, number, played_on, notes:campaign_documents(count), proposed:session_events(count), approved:session_events(count), summary:session_summaries(status)',
      )
      .eq('campaign_id', campaignId)
      .eq('proposed.status', 'proposed')
      .eq('approved.status', 'approved')
      .order('number', { ascending: false });
    if (response.error) throw new Error(`Falha ao listar as sessões: ${response.error.code}`);
    const rows: unknown = response.data;
    return z
      .array(rowSchema)
      .parse(rows)
      .map((r) => ({
        id: r.id,
        number: r.number,
        playedOn: r.played_on,
        notes: r.notes,
        pending: r.proposed + (r.summary?.status === 'proposed' ? 1 : 0),
        approved: r.approved,
      }));
  };
}

export function supabaseCreateSession(supabaseUrl: string, publishableKey: string): CreateSession {
  return async ({ accessToken }, campaignId, { number, playedOn }) => {
    const response = await clientAs(supabaseUrl, publishableKey, accessToken)
      .from('sessions')
      .insert({ campaign_id: campaignId, number, played_on: playedOn })
      .select('id')
      .single();
    if (response.error?.code === INSUFFICIENT_PRIVILEGE) return { error: 'forbidden' };
    if (response.error?.code === UNIQUE_VIOLATION) return { error: 'number_taken' };
    if (response.error) throw new Error(`Falha ao criar a sessão: ${response.error.code}`);
    const row: unknown = response.data;
    return { id: z.object({ id: z.uuid() }).parse(row).id };
  };
}

export function supabaseDeleteSession(supabaseUrl: string, publishableKey: string): DeleteSession {
  return async ({ accessToken }, campaignId, sessionId) => {
    const response = await clientAs(supabaseUrl, publishableKey, accessToken)
      .from('sessions')
      .delete()
      .eq('id', sessionId)
      .eq('campaign_id', campaignId)
      .select('id');
    if (response.error) throw new Error(`Falha ao apagar a sessão: ${response.error.code}`);
    const rows: unknown = response.data;
    return z.array(z.object({ id: z.uuid() })).parse(rows).length > 0;
  };
}
