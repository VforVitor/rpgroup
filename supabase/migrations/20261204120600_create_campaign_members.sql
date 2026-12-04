-- O papel fica na ligação entre usuário e campanha (ADR-06).
create table public.campaign_members (
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  user_id     uuid not null references public.profiles (id),
  role        public.member_role not null,
  primary key (campaign_id, user_id)
);

-- Usado por private.shares_campaign_with, que procura as campanhas de um usuário.
create index campaign_members_user_id_idx on public.campaign_members (user_id);

alter table public.campaign_members enable row level security;

revoke all on table public.campaign_members from anon;
-- Um membro nunca troca de campanha nem de usuário; só o papel muda.
revoke update on table public.campaign_members from authenticated;
grant update (role) on table public.campaign_members to authenticated;
