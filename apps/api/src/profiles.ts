import { createClient } from '@supabase/supabase-js';

export type Profile = { id: string; display_name: string };

/** Lê o perfil do próprio usuário. Implementações reais consultam como o usuário (RLS). */
export type GetOwnProfile = (user: { id: string; accessToken: string }) => Promise<Profile | null>;

/**
 * Cliente do Supabase que age como o usuário: cada consulta leva o JWT dele,
 * então o RLS decide o que ele vê. Nunca usa a service_role (ADR-13).
 */
export function supabaseGetOwnProfile(supabaseUrl: string, publishableKey: string): GetOwnProfile {
  return async ({ id, accessToken }) => {
    const client = createClient(supabaseUrl, publishableKey, {
      accessToken: () => Promise.resolve(accessToken),
    });
    const { data, error } = await client
      .from('profiles')
      .select('id, display_name')
      .eq('id', id)
      .maybeSingle<Profile>();
    if (error) throw new Error(`Falha ao ler o perfil: ${error.code}`);
    return data;
  };
}
