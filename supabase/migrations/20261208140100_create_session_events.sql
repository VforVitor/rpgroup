-- Eventos de uma sessão (docs/arquitetura.md, 3.5). Nascem da extração das anotações (Fase 3) e
-- valem só depois da aprovação do mestre.
--
-- Todo evento nasce 'proposed' e 'gm_only' (ADR-33), e o banco garante isso: quem grava escolhe só
-- a sessão, o texto e a anotação de origem. Uma anotação com instruções escondidas não consegue
-- fazer um evento nascer aprovado ou público. Só o mestre muda o status e a visibilidade, depois.
create table public.session_events (
  id                 uuid primary key default gen_random_uuid(),
  campaign_id        uuid not null references public.campaigns (id) on delete cascade,
  session_id         uuid not null,
  description        text not null check (char_length(btrim(description)) between 1 and 2000),
  visibility         public.visibility not null default 'gm_only',
  status             public.review_status not null default 'proposed',
  source_document_id uuid,
  -- A ordem dos eventos na sessão. clock_timestamp, e não now, para que eventos gravados na mesma
  -- transação saiam na ordem em que foram gravados.
  created_at         timestamptz not null default clock_timestamp(),
  unique (id, campaign_id),  -- alvo das FKs compostas das tabelas filhas (ADR-42)
  foreign key (session_id, campaign_id)
    references public.sessions (id, campaign_id) on delete cascade,
  -- Apagar a anotação não apaga o evento: só tira a origem.
  foreign key (source_document_id, campaign_id)
    references public.campaign_documents (id, campaign_id) on delete set null (source_document_id)
);

create index session_events_session_idx on public.session_events (session_id, created_at);

alter table public.session_events enable row level security;

revoke all on table public.session_events from anon, authenticated;
grant select, delete on table public.session_events to authenticated;
grant insert (campaign_id, session_id, description, source_document_id) on table public.session_events to authenticated;
grant update (description, visibility, status) on table public.session_events to authenticated;

create policy "session_events: mestre lê tudo, membro lê os aprovados e públicos"
  on public.session_events for select to authenticated
  using (
    private.is_campaign_gm(campaign_id)
    or (status = 'approved' and visibility = 'public' and private.is_campaign_member(campaign_id))
  );

create policy "session_events: mestre cria"
  on public.session_events for insert to authenticated
  with check (private.is_campaign_gm(campaign_id));

create policy "session_events: mestre altera"
  on public.session_events for update to authenticated
  using (private.is_campaign_gm(campaign_id))
  with check (private.is_campaign_gm(campaign_id));

create policy "session_events: mestre apaga"
  on public.session_events for delete to authenticated
  using (private.is_campaign_gm(campaign_id));
