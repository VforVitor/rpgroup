create table public.campaigns (
  id         uuid primary key default gen_random_uuid(),
  ruleset_id uuid not null references public.rulesets (id),
  name       text not null check (char_length(trim(name)) between 1 and 120),
  created_at timestamptz not null default now()
);

alter table public.campaigns enable row level security;

revoke all on table public.campaigns from anon;
-- Campanhas são criadas só por public.create_campaign (ADR-43). Depois, só o nome muda.
revoke insert, update on table public.campaigns from authenticated;
grant update (name) on table public.campaigns to authenticated;
