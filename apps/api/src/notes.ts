import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';

type User = { id: string; accessToken: string };

/** Uma anotação de sessão (ADR-53). "mine" diz se quem pediu é o autor. */
export type Note = { id: string; content: string; createdAt: string; author: string | null; mine: boolean };

/** As anotações da sessão que o usuário vê: o mestre vê todas; o jogador, só as que enviou (RLS). */
export type ListNotes = (user: User, campaignId: string, sessionId: string) => Promise<Note[]>;
/** Envia uma anotação em nome do usuário; qualquer membro consegue (RLS). */
export type CreateNote = (
  user: User,
  campaignId: string,
  sessionId: string,
  content: string,
) => Promise<{ id: string } | { error: 'forbidden' | 'not_found' }>;
/** Apaga uma anotação; false quando não havia o que apagar ou o RLS não deixou. */
export type DeleteNote = (user: User, campaignId: string, noteId: string) => Promise<boolean>;

// Consultas com o JWT do usuário; nunca a service_role (ADR-13).
function clientAs(supabaseUrl: string, publishableKey: string, accessToken: string) {
  return createClient(supabaseUrl, publishableKey, { accessToken: () => Promise.resolve(accessToken) });
}

const INSUFFICIENT_PRIVILEGE = '42501';
const FOREIGN_KEY_VIOLATION = '23503';

const rowSchema = z.object({
  id: z.uuid(),
  content: z.string(),
  created_at: z.string(),
  created_by: z.uuid(),
  author: z.object({ display_name: z.string() }).nullable(),
});

export function supabaseListNotes(supabaseUrl: string, publishableKey: string): ListNotes {
  return async ({ id: userId, accessToken }, campaignId, sessionId) => {
    const response = await clientAs(supabaseUrl, publishableKey, accessToken)
      .from('campaign_documents')
      .select('id, content, created_at, created_by, author:profiles!campaign_documents_created_by_fkey (display_name)')
      .eq('campaign_id', campaignId)
      .eq('session_id', sessionId)
      // Anotações enviadas no mesmo instante saem sempre na mesma ordem.
      .order('created_at', { ascending: true })
      .order('id', { ascending: true });
    // Nunca o conteúdo nos logs (CLAUDE.md): só o código do erro.
    if (response.error) throw new Error(`Falha ao listar as anotações: ${response.error.code}`);
    const rows: unknown = response.data;
    return z
      .array(rowSchema)
      .parse(rows)
      .map((r) => ({
        id: r.id,
        content: r.content,
        createdAt: r.created_at,
        // O perfil do autor pode não estar visível (RLS de profiles); a tela mostra "alguém".
        author: r.author?.display_name ?? null,
        mine: r.created_by === userId,
      }));
  };
}

export function supabaseCreateNote(supabaseUrl: string, publishableKey: string): CreateNote {
  return async ({ accessToken }, campaignId, sessionId, content) => {
    // O autor e a data vêm do banco: a tabela só aceita a sessão e o texto de quem envia.
    const response = await clientAs(supabaseUrl, publishableKey, accessToken)
      .from('campaign_documents')
      .insert({ campaign_id: campaignId, session_id: sessionId, content })
      .select('id')
      .single();
    if (response.error?.code === INSUFFICIENT_PRIVILEGE) return { error: 'forbidden' };
    // A sessão não existe nesta campanha (chave composta, ADR-42).
    if (response.error?.code === FOREIGN_KEY_VIOLATION) return { error: 'not_found' };
    if (response.error) throw new Error(`Falha ao enviar a anotação: ${response.error.code}`);
    const row: unknown = response.data;
    return { id: z.object({ id: z.uuid() }).parse(row).id };
  };
}

export function supabaseDeleteNote(supabaseUrl: string, publishableKey: string): DeleteNote {
  return async ({ accessToken }, campaignId, noteId) => {
    const response = await clientAs(supabaseUrl, publishableKey, accessToken)
      .from('campaign_documents')
      .delete()
      .eq('id', noteId)
      .eq('campaign_id', campaignId)
      .select('id');
    if (response.error) throw new Error(`Falha ao apagar a anotação: ${response.error.code}`);
    const rows: unknown = response.data;
    return z.array(z.object({ id: z.uuid() })).parse(rows).length > 0;
  };
}
