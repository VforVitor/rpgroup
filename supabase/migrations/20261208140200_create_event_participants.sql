-- Personagens que participaram de um evento (docs/arquitetura.md, 3.5). O campaign_id repetido,
-- com as duas chaves compostas, impede ligar um evento a um personagem de outra campanha (ADR-42).
create table public.event_participants (
  event_id     uuid not null,
  character_id uuid not null,
  campaign_id  uuid not null,
  primary key (event_id, character_id),
  foreign key (event_id, campaign_id)
    references public.session_events (id, campaign_id) on delete cascade,
  foreign key (character_id, campaign_id)
    references public.characters (id, campaign_id) on delete cascade
);

create index event_participants_character_idx on public.event_participants (character_id);

alter table public.event_participants enable row level security;

-- Sem update: para trocar um participante, o mestre tira um e põe outro.
revoke all on table public.event_participants from anon, authenticated;
grant select, insert, delete on table public.event_participants to authenticated;

-- Quem lê vê o participante só se vê o evento e o personagem: o RLS das duas tabelas vale dentro
-- das subconsultas. Assim, um NPC oculto não aparece num evento público.
create policy "event_participants: quem vê o evento e o personagem"
  on public.event_participants for select to authenticated
  using (
    exists (select 1 from public.session_events e where e.id = event_id)
    and exists (select 1 from public.characters c where c.id = character_id)
  );

create policy "event_participants: mestre liga"
  on public.event_participants for insert to authenticated
  with check (private.is_campaign_gm(campaign_id));

create policy "event_participants: mestre desliga"
  on public.event_participants for delete to authenticated
  using (private.is_campaign_gm(campaign_id));
