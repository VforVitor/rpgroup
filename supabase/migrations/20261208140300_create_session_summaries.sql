-- Resumo de uma sessão (docs/arquitetura.md, 3.2): um por sessão, gerado pela extração (Fase 3).
-- Nasce 'proposed' e o banco garante isso: quem grava escolhe só a sessão e o texto. Os jogadores
-- leem só o resumo aprovado.
create table public.session_summaries (
  session_id  uuid primary key,
  campaign_id uuid not null,
  content     text not null check (char_length(btrim(content)) between 1 and 20000),
  status      public.review_status not null default 'proposed',
  unique (session_id, campaign_id),  -- alvo da FK composta dos chunks (ADR-42)
  foreign key (session_id, campaign_id)
    references public.sessions (id, campaign_id) on delete cascade
);

alter table public.session_summaries enable row level security;

revoke all on table public.session_summaries from anon, authenticated;
grant select, delete on table public.session_summaries to authenticated;
grant insert (session_id, campaign_id, content) on table public.session_summaries to authenticated;
grant update (content, status) on table public.session_summaries to authenticated;

create policy "session_summaries: mestre lê tudo, membro lê o aprovado"
  on public.session_summaries for select to authenticated
  using (
    private.is_campaign_gm(campaign_id)
    or (status = 'approved' and private.is_campaign_member(campaign_id))
  );

create policy "session_summaries: mestre cria"
  on public.session_summaries for insert to authenticated
  with check (private.is_campaign_gm(campaign_id));

create policy "session_summaries: mestre altera"
  on public.session_summaries for update to authenticated
  using (private.is_campaign_gm(campaign_id))
  with check (private.is_campaign_gm(campaign_id));

create policy "session_summaries: mestre apaga"
  on public.session_summaries for delete to authenticated
  using (private.is_campaign_gm(campaign_id));
