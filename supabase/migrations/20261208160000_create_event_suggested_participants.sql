-- Nomes citados num evento que não correspondem a nenhum personagem da campanha: sugestões de NPC
-- para o mestre, que decide na fila de aprovação. Nada é criado sozinho (plano da Fase 3).
--
-- Fica numa tabela própria, só do mestre, e não numa coluna de session_events: o RLS controla o
-- acesso por linha (ADR-32), e uma coluna apareceria para os jogadores quando o evento fosse
-- aprovado e publicado. O nome citado pode ser o de um NPC secreto.
create table public.event_suggested_participants (
  event_id    uuid not null,
  campaign_id uuid not null,
  name        text not null check (char_length(btrim(name)) between 1 and 120),
  primary key (event_id, name),
  foreign key (event_id, campaign_id)
    references public.session_events (id, campaign_id) on delete cascade
);

alter table public.event_suggested_participants enable row level security;

-- Sem update: o mestre descarta a sugestão (apaga) ou a transforma em personagem na fila.
revoke all on table public.event_suggested_participants from anon, authenticated;
grant select, insert, delete on table public.event_suggested_participants to authenticated;

create policy "event_suggested_participants: só o mestre lê"
  on public.event_suggested_participants for select to authenticated
  using (private.is_campaign_gm(campaign_id));

create policy "event_suggested_participants: só o mestre grava"
  on public.event_suggested_participants for insert to authenticated
  with check (private.is_campaign_gm(campaign_id));

create policy "event_suggested_participants: só o mestre apaga"
  on public.event_suggested_participants for delete to authenticated
  using (private.is_campaign_gm(campaign_id));
