-- Convites para entrar numa campanha (ADR-50). O código não fica no banco, só o hash SHA-256
-- dele: quem lê a tabela não consegue entrar. Vale 7 dias, para o grupo todo, até o mestre revogar.
create extension if not exists pgcrypto with schema extensions;

create table public.campaign_invites (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  code_hash   bytea not null unique check (octet_length(code_hash) = 32),
  created_by  uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '7 days',
  check (expires_at > created_at and expires_at <= created_at + interval '7 days')
);

create index campaign_invites_campaign_id_idx on public.campaign_invites (campaign_id);

alter table public.campaign_invites enable row level security;

revoke all on table public.campaign_invites from anon, authenticated;
-- O mestre lê os convites sem o hash, cria só pela função (que escolhe o código) e revoga.
grant select (id, campaign_id, created_by, created_at, expires_at) on table public.campaign_invites to authenticated;
grant insert (campaign_id, code_hash) on table public.campaign_invites to authenticated;
grant delete on table public.campaign_invites to authenticated;

create policy "campaign_invites: mestre lê"
  on public.campaign_invites for select to authenticated
  using (private.is_campaign_gm(campaign_id));

create policy "campaign_invites: mestre cria"
  on public.campaign_invites for insert to authenticated
  with check (private.is_campaign_gm(campaign_id) and created_by = (select auth.uid()));

create policy "campaign_invites: mestre revoga"
  on public.campaign_invites for delete to authenticated
  using (private.is_campaign_gm(campaign_id));
