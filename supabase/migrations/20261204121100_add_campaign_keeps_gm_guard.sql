-- Uma campanha nunca fica sem mestre.
-- Roda depois da instrução inteira, então remover todos os mestres de uma vez também é barrado.
-- Quando a própria campanha foi apagada (cascade), a remoção dos membros é permitida.
-- security definer: quem acabou de sair da campanha já não enxerga as linhas dela pelo RLS,
-- e a contagem de mestres ficaria errada (ADR-43).
create function private.ensure_campaign_keeps_gm()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.role = 'gm'
     and exists (select 1 from public.campaigns c where c.id = old.campaign_id)
     and not exists (
       select 1
       from public.campaign_members m
       where m.campaign_id = old.campaign_id
         and m.role = 'gm'
     )
  then
    raise exception 'a campanha precisa de pelo menos um mestre';
  end if;

  return null;
end;
$$;

revoke all on function private.ensure_campaign_keeps_gm() from public, anon, authenticated;

create trigger campaign_keeps_gm
  after update or delete on public.campaign_members
  for each row execute function private.ensure_campaign_keeps_gm();
