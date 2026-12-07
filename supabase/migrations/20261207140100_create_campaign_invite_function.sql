-- Gera um convite e devolve o código, que só aparece aqui (ADR-50). security invoker: a política
-- de insert decide que só o mestre da campanha cria. O código tem 128 bits aleatórios, em hexadecimal.
create function public.create_campaign_invite(p_campaign_id uuid)
returns table (id uuid, code text, expires_at timestamptz)
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_code text := encode(extensions.gen_random_bytes(16), 'hex');
begin
  return query
    insert into public.campaign_invites as i (campaign_id, code_hash)
    values (p_campaign_id, extensions.digest(v_code, 'sha256'))
    returning i.id, v_code, i.expires_at;
end;
$$;

revoke all on function public.create_campaign_invite(uuid) from public, anon;
grant execute on function public.create_campaign_invite(uuid) to authenticated;
