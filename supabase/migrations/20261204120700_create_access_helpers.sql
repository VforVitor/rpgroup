-- Funções auxiliares das políticas de RLS (ADR-43).
-- security definer para consultar campaign_members sem recursão no RLS da própria tabela.
-- Devolvem só verdadeiro ou falso sobre quem chama (auth.uid()), nunca dados.

create function private.is_campaign_member(p_campaign_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.campaign_members m
    where m.campaign_id = p_campaign_id
      and m.user_id = (select auth.uid())
  );
$$;

create function private.is_campaign_gm(p_campaign_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.campaign_members m
    where m.campaign_id = p_campaign_id
      and m.user_id = (select auth.uid())
      and m.role = 'gm'
  );
$$;

create function private.shares_campaign_with(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.campaign_members mine
    join public.campaign_members theirs on theirs.campaign_id = mine.campaign_id
    where mine.user_id = (select auth.uid())
      and theirs.user_id = p_user_id
  );
$$;

revoke all on function private.is_campaign_member(uuid) from public, anon;
revoke all on function private.is_campaign_gm(uuid) from public, anon;
revoke all on function private.shares_campaign_with(uuid) from public, anon;

grant execute on function private.is_campaign_member(uuid) to authenticated;
grant execute on function private.is_campaign_gm(uuid) to authenticated;
grant execute on function private.shares_campaign_with(uuid) to authenticated;
