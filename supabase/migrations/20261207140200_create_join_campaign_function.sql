-- Entra numa campanha com um código de convite, como jogador (ADR-50).
-- security definer como a create_campaign (ADR-43): quem ainda não é membro não enxerga o convite
-- pelo RLS. Só acrescenta quem chama, nunca outra pessoa, e só devolve o id da campanha em que ele
-- entrou. Código errado, expirado ou revogado dão o mesmo erro, para um palpite não revelar nada.
-- Quem já é membro continua com o papel que tem.
create function public.join_campaign(p_code text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user_id     uuid := (select auth.uid());
  v_campaign_id uuid;
begin
  if v_user_id is null then
    raise exception 'usuário não autenticado' using errcode = '42501';
  end if;

  select i.campaign_id into v_campaign_id
  from public.campaign_invites i
  where i.code_hash = extensions.digest(lower(btrim(coalesce(p_code, ''))), 'sha256')
    and i.expires_at > now();

  if v_campaign_id is null then
    raise exception 'convite inválido' using errcode = '22023';
  end if;

  insert into public.campaign_members (campaign_id, user_id, role)
  values (v_campaign_id, v_user_id, 'player')
  on conflict do nothing;

  return v_campaign_id;
end;
$$;

revoke all on function public.join_campaign(text) from public, anon;
grant execute on function public.join_campaign(text) to authenticated;
