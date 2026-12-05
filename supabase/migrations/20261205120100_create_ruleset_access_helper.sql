-- Função auxiliar da política de leitura de rule_entries (ADR-43).
-- Verdadeiro se quem chama participa de alguma campanha daquele sistema de regras.
create function private.uses_ruleset(p_ruleset_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.campaigns c
    join public.campaign_members m on m.campaign_id = c.id
    where c.ruleset_id = p_ruleset_id
      and m.user_id = (select auth.uid())
  );
$$;

revoke all on function private.uses_ruleset(uuid) from public, anon;
grant execute on function private.uses_ruleset(uuid) to authenticated;
