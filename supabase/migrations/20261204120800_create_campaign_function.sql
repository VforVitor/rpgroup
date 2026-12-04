-- Cria a campanha e registra quem chamou como mestre, na mesma transação (ADR-43).
create function public.create_campaign(p_name text, p_ruleset_id uuid)
returns uuid
language plpgsql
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

  insert into public.campaigns (name, ruleset_id)
  values (p_name, p_ruleset_id)
  returning id into v_campaign_id;

  insert into public.campaign_members (campaign_id, user_id, role)
  values (v_campaign_id, v_user_id, 'gm');

  return v_campaign_id;
end;
$$;

revoke all on function public.create_campaign(text, uuid) from public, anon;
grant execute on function public.create_campaign(text, uuid) to authenticated;
