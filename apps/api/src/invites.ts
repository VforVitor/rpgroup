import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';

type User = { id: string; accessToken: string };

export type Invite = { id: string; createdAt: string; expiresAt: string };
export type NewInvite = { id: string; code: string; expiresAt: string };

/** Gera um convite; só o mestre da campanha consegue (RLS). O código só aparece aqui. */
export type CreateInvite = (user: User, campaignId: string) => Promise<NewInvite | { error: 'forbidden' }>;
/** Convites ainda válidos da campanha; para quem não é mestre, o RLS devolve nenhum. */
export type ListInvites = (user: User, campaignId: string) => Promise<Invite[]>;
/** Revoga um convite; devolve false quando não havia o que revogar (ou o RLS não deixou). */
export type RevokeInvite = (user: User, campaignId: string, inviteId: string) => Promise<boolean>;
/** Entra na campanha do convite como jogador. */
export type JoinCampaign = (user: User, code: string) => Promise<{ campaignId: string } | { error: 'invalid_invite' }>;

// Consultas com o JWT do usuário; nunca a service_role (ADR-13).
function clientAs(supabaseUrl: string, publishableKey: string, accessToken: string) {
  return createClient(supabaseUrl, publishableKey, { accessToken: () => Promise.resolve(accessToken) });
}

const INSUFFICIENT_PRIVILEGE = '42501';
const INVALID_INVITE = '22023';

const newInviteSchema = z.array(z.object({ id: z.uuid(), code: z.string().regex(/^[0-9a-f]{32}$/), expires_at: z.string() })).length(1);
const inviteSchema = z.object({ id: z.uuid(), created_at: z.string(), expires_at: z.string() });

export function supabaseCreateInvite(supabaseUrl: string, publishableKey: string): CreateInvite {
  return async ({ accessToken }, campaignId) => {
    const response = await clientAs(supabaseUrl, publishableKey, accessToken).rpc('create_campaign_invite', {
      p_campaign_id: campaignId,
    });
    if (response.error?.code === INSUFFICIENT_PRIVILEGE) return { error: 'forbidden' };
    if (response.error) throw new Error(`Falha ao gerar o convite: ${response.error.code}`);
    const rows: unknown = response.data;
    const [row] = newInviteSchema.parse(rows);
    if (!row) throw new Error('Convite sem linha');
    return { id: row.id, code: row.code, expiresAt: row.expires_at };
  };
}

export function supabaseListInvites(supabaseUrl: string, publishableKey: string): ListInvites {
  return async ({ accessToken }, campaignId) => {
    // Os vencidos continuam no banco, mas não servem mais; o filtro só restringe o que o RLS deixa.
    const response = await clientAs(supabaseUrl, publishableKey, accessToken)
      .from('campaign_invites')
      .select('id, created_at, expires_at')
      .eq('campaign_id', campaignId)
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false });
    if (response.error) throw new Error(`Falha ao listar os convites: ${response.error.code}`);
    const rows: unknown = response.data;
    return z
      .array(inviteSchema)
      .parse(rows)
      .map((r) => ({ id: r.id, createdAt: r.created_at, expiresAt: r.expires_at }));
  };
}

export function supabaseRevokeInvite(supabaseUrl: string, publishableKey: string): RevokeInvite {
  return async ({ accessToken }, campaignId, inviteId) => {
    const response = await clientAs(supabaseUrl, publishableKey, accessToken)
      .from('campaign_invites')
      .delete()
      .eq('id', inviteId)
      .eq('campaign_id', campaignId)
      .select('id');
    if (response.error) throw new Error(`Falha ao revogar o convite: ${response.error.code}`);
    const rows: unknown = response.data;
    return z.array(z.object({ id: z.uuid() })).parse(rows).length > 0;
  };
}

export function supabaseJoinCampaign(supabaseUrl: string, publishableKey: string): JoinCampaign {
  return async ({ accessToken }, code) => {
    const response = await clientAs(supabaseUrl, publishableKey, accessToken).rpc('join_campaign', { p_code: code });
    if (response.error?.code === INVALID_INVITE) return { error: 'invalid_invite' };
    if (response.error) throw new Error(`Falha ao entrar na campanha: ${response.error.code}`);
    const id: unknown = response.data;
    return { campaignId: z.uuid().parse(id) };
  };
}
