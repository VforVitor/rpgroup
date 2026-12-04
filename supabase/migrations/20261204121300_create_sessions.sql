create table public.sessions (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  number      int not null check (number > 0),
  played_on   date,
  unique (campaign_id, number),
  unique (id, campaign_id)  -- alvo das FKs compostas das tabelas filhas (ADR-42)
);

alter table public.sessions enable row level security;

revoke all on table public.sessions from anon;
-- A sessão nunca muda de campanha.
revoke update on table public.sessions from authenticated;
grant update (number, played_on) on table public.sessions to authenticated;

create policy "sessions: membros leem"
  on public.sessions for select to authenticated
  using (private.is_campaign_member(campaign_id));

create policy "sessions: mestre cria"
  on public.sessions for insert to authenticated
  with check (private.is_campaign_gm(campaign_id));

create policy "sessions: mestre altera"
  on public.sessions for update to authenticated
  using (private.is_campaign_gm(campaign_id))
  with check (private.is_campaign_gm(campaign_id));

create policy "sessions: mestre apaga"
  on public.sessions for delete to authenticated
  using (private.is_campaign_gm(campaign_id));
