-- Decisões do mestre sobre regras (ADR-35, arquitetura 3.6). Valem só na campanha em que foram
-- tomadas e, dentro dela, prevalecem sobre o texto do livro. São cadastradas à mão pelo mestre,
-- sem extração (ADR-53), então não há proposta nem aprovação: a decisão vale assim que é gravada.
--
-- Respostas da mesa (dezembro de 2026): toda decisão é pública para os membros da campanha; o
-- mestre só cadastra e apaga, sem editar (para mudar, apaga e cadastra de novo); na busca, a
-- decisão aparece em destaque e o texto do livro logo abaixo.
--
-- O ruleset_id repetido, com as duas chaves compostas, garante que a entrada ligada é do sistema de
-- regras da campanha (a lacuna da seção 3.9 da arquitetura, aqui fechada pelo banco).
create table public.campaign_rulings (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null,
  ruleset_id  uuid not null,
  entry_id    uuid,
  session_id  uuid,
  question    text not null check (char_length(btrim(question)) between 1 and 500),
  ruling      text not null check (char_length(btrim(ruling)) between 1 and 4000),
  created_by  uuid not null default auth.uid() references public.profiles (id),
  created_at  timestamptz not null default now(),
  unique (id, campaign_id),  -- alvo das FKs compostas dos chunks (ADR-42)
  foreign key (campaign_id, ruleset_id)
    references public.campaigns (id, ruleset_id) on delete cascade,
  -- Uma entrada que sai do livro numa nova ingestão não apaga a decisão: só tira a ligação.
  foreign key (entry_id, ruleset_id)
    references public.rule_entries (id, ruleset_id) on delete set null (entry_id),
  -- Apagar a sessão não apaga a decisão: só tira a sessão.
  foreign key (session_id, campaign_id)
    references public.sessions (id, campaign_id) on delete set null (session_id)
);

create index campaign_rulings_campaign_idx on public.campaign_rulings (campaign_id, created_at desc);
create index campaign_rulings_entry_idx on public.campaign_rulings (entry_id);

alter table public.campaign_rulings enable row level security;

-- Sem update: para mudar, o mestre apaga e cadastra de novo. Quem cadastra e quando vêm do banco.
revoke all on table public.campaign_rulings from anon, authenticated;
grant select, delete on table public.campaign_rulings to authenticated;
grant insert (campaign_id, ruleset_id, entry_id, session_id, question, ruling) on table public.campaign_rulings to authenticated;

create policy "campaign_rulings: membros leem"
  on public.campaign_rulings for select to authenticated
  using (private.is_campaign_member(campaign_id));

create policy "campaign_rulings: mestre cadastra em nome próprio"
  on public.campaign_rulings for insert to authenticated
  with check (created_by = (select auth.uid()) and private.is_campaign_gm(campaign_id));

create policy "campaign_rulings: mestre apaga"
  on public.campaign_rulings for delete to authenticated
  using (private.is_campaign_gm(campaign_id));
