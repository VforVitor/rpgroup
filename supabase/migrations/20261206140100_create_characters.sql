-- Personagens da campanha, PCs e NPCs na mesma tabela (docs/arquitetura.md, 3.3).
create table public.characters (
  id            uuid primary key default gen_random_uuid(),
  campaign_id   uuid not null references public.campaigns (id) on delete cascade,
  kind          public.character_kind not null,
  -- Dono do PC. Um PC pode ficar sem dono até o jogador entrar; NPC nunca tem dono.
  owner_user_id uuid references public.profiles (id) on delete set null,
  name          text not null check (char_length(trim(name)) between 1 and 120),
  -- Só NPCs ficam ocultos dos jogadores; um PC é sempre visível na campanha.
  visibility    public.visibility not null default 'public',
  -- Estado atual da ficha (ADR-31), validado pelo módulo do sistema de regras.
  sheet         jsonb,
  unique (id, campaign_id),  -- alvo das FKs compostas das tabelas filhas (ADR-42)
  constraint characters_npc_has_no_owner check (kind = 'pc' or owner_user_id is null),
  constraint characters_only_npc_hidden check (kind = 'npc' or visibility = 'public')
);

create index characters_campaign_id_idx on public.characters (campaign_id);
create index characters_owner_user_id_idx on public.characters (owner_user_id);

alter table public.characters enable row level security;

revoke all on table public.characters from anon;
-- Na Fase 2 o personagem não é editado: um erro de conversão se corrige apagando e criando de
-- novo. A ficha passa a mudar só por mudança aprovada na Fase 3.
revoke update on table public.characters from authenticated;

create policy "characters: mestre lê todos, jogador lê os públicos"
  on public.characters for select to authenticated
  using (
    private.is_campaign_gm(campaign_id)
    or (visibility = 'public' and private.is_campaign_member(campaign_id))
  );

create policy "characters: mestre cria"
  on public.characters for insert to authenticated
  with check (private.is_campaign_gm(campaign_id));

create policy "characters: mestre apaga"
  on public.characters for delete to authenticated
  using (private.is_campaign_gm(campaign_id));
