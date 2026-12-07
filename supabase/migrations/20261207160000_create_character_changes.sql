-- Histórico das mudanças de ficha e de técnicas (ADR-54). Cada linha diz quem mudou, quando, em
-- qual sessão, o motivo e o que mudou. Não há aprovação: o jogador aplica as mudanças do próprio
-- personagem. Só a função apply_character_change escreve aqui, junto com a mudança, então o
-- histórico não tem como ficar para trás.
create table public.character_changes (
  id           uuid primary key default gen_random_uuid(),
  character_id uuid not null,
  campaign_id  uuid not null,
  session_id   uuid,
  changed_by   uuid not null references public.profiles (id),
  changed_at   timestamptz not null default now(),
  reason       text not null check (char_length(btrim(reason)) between 1 and 500),
  -- { sheetBefore, sheetAfter, techniquesAdded: [...], techniquesRemoved: [...] }
  change       jsonb not null check (jsonb_typeof(change) = 'object'),
  foreign key (character_id, campaign_id)
    references public.characters (id, campaign_id) on delete cascade,
  -- Apagar a sessão não apaga o histórico: só tira a sessão da linha.
  foreign key (session_id, campaign_id)
    references public.sessions (id, campaign_id) on delete set null (session_id)
);

create index character_changes_character_idx on public.character_changes (character_id, changed_at desc);

alter table public.character_changes enable row level security;

revoke all on table public.character_changes from anon, authenticated;
grant select on table public.character_changes to authenticated;

-- O jogador lê o histórico dos personagens que ele vê; o RLS de characters esconde os NPCs ocultos.
create policy "character_changes: mestre lê tudo, jogador lê o dos personagens que vê"
  on public.character_changes for select to authenticated
  using (
    private.is_campaign_gm(campaign_id)
    or (
      private.is_campaign_member(campaign_id)
      and exists (select 1 from public.characters c where c.id = character_id)
    )
  );
