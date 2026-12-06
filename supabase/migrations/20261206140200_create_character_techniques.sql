-- Técnicas que o personagem conhece, ligadas à definição do livro (ADR-30).
create table public.character_techniques (
  id           uuid primary key default gen_random_uuid(),
  character_id uuid not null,
  campaign_id  uuid not null,
  -- A referência não confere se a entrada é do sistema da campanha; a aplicação confere
  -- (docs/arquitetura.md, 3.9). O RLS de rule_entries continua decidindo quem lê a entrada.
  entry_id     uuid not null references public.rule_entries (id),
  -- Nome que o jogador deu à técnica, como "Kaminari Dama" para o efeito Canhão.
  custom_name  text check (char_length(trim(custom_name)) between 1 and 120),
  -- Nível do poder com que o personagem usa a técnica. Os limites são do módulo do sistema.
  power_level  int check (power_level > 0),
  notes        text check (char_length(notes) <= 2000),
  foreign key (character_id, campaign_id)
    references public.characters (id, campaign_id) on delete cascade
);

create index character_techniques_character_id_idx on public.character_techniques (character_id, campaign_id);
create index character_techniques_entry_id_idx on public.character_techniques (entry_id);

alter table public.character_techniques enable row level security;

revoke all on table public.character_techniques from anon;
-- Na Fase 2 o mestre só cria técnicas; elas saem junto com o personagem apagado. Mudar uma
-- técnica passa a ser por mudança aprovada na Fase 3.
revoke update, delete on table public.character_techniques from authenticated;

create policy "character_techniques: mestre lê todas, jogador lê as de personagens públicos"
  on public.character_techniques for select to authenticated
  using (
    private.is_campaign_gm(campaign_id)
    or (
      private.is_campaign_member(campaign_id)
      and exists (
        select 1 from public.characters c
        where c.id = character_id and c.visibility = 'public'
      )
    )
  );

create policy "character_techniques: mestre cria"
  on public.character_techniques for insert to authenticated
  with check (private.is_campaign_gm(campaign_id));
