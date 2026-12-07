-- Documentos da campanha (seção 3.4 da arquitetura). Por enquanto, só as anotações de sessão:
-- qualquer membro envia, e a anotação de um jogador fica visível só para ele e para o mestre
-- (ADR-53). O mestre escolhe depois quais passam pela extração (ADR-52).
--
-- Fora por enquanto, até existir quem use: o tipo do documento e a visibilidade (só há anotações,
-- e toda anotação é reservada), o título (a sessão e o autor identificam a anotação) e o
-- content_hash (serve para reindexar os chunks da busca semântica, que ainda não existem).
-- Não há edição: quem errou apaga e envia de novo. Assim a anotação não muda depois que o mestre
-- extraiu os eventos dela.
create table public.campaign_documents (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  session_id  uuid not null,
  content     text not null check (char_length(btrim(content)) between 1 and 20000),
  created_by  uuid not null default auth.uid() references public.profiles (id),
  created_at  timestamptz not null default now(),
  unique (id, campaign_id),  -- alvo das FKs compostas das tabelas filhas (ADR-42)
  -- As anotações pertencem à sessão: apagar a sessão apaga as anotações dela.
  foreign key (session_id, campaign_id)
    references public.sessions (id, campaign_id) on delete cascade
);

create index campaign_documents_session_idx on public.campaign_documents (session_id, created_at);

alter table public.campaign_documents enable row level security;

-- Quem envia só escolhe a sessão e o texto: o autor e a data vêm do banco.
revoke all on table public.campaign_documents from anon, authenticated;
grant select, delete on table public.campaign_documents to authenticated;
grant insert (campaign_id, session_id, content) on table public.campaign_documents to authenticated;

create policy "campaign_documents: mestre lê tudo, membro lê as que enviou"
  on public.campaign_documents for select to authenticated
  using (
    private.is_campaign_gm(campaign_id)
    or (created_by = (select auth.uid()) and private.is_campaign_member(campaign_id))
  );

create policy "campaign_documents: membro envia em nome próprio"
  on public.campaign_documents for insert to authenticated
  with check (created_by = (select auth.uid()) and private.is_campaign_member(campaign_id));

create policy "campaign_documents: mestre apaga qualquer uma, membro apaga as que enviou"
  on public.campaign_documents for delete to authenticated
  using (
    private.is_campaign_gm(campaign_id)
    or (created_by = (select auth.uid()) and private.is_campaign_member(campaign_id))
  );
