-- Entradas do livro do sistema de regras (arquitetura 3.2, ADR-28).
-- Gravadas só pelo script de ingestão, com a service_role (ADR-13); nenhum usuário escreve.
create table public.rule_entries (
  id          uuid primary key default gen_random_uuid(),
  ruleset_id  uuid not null,
  parent_id   uuid,                 -- ex.: o efeito Canhão pertence ao poder Raiton
  kind        text not null check (kind <> ''),  -- os tipos vêm do módulo do sistema, não do núcleo
  name        text not null check (name <> ''),
  source_path text not null check (source_path <> ''),  -- caminho no sumário; chave da ingestão
  source      text not null check (source <> ''),       -- livro e página, para citação
  data        jsonb not null default '{}' check (jsonb_typeof(data) = 'object'),
  body        text not null,        -- texto da entrada, como no livro
  language    regconfig not null,   -- copiado do sistema de regras (ADR-27)
  search      tsvector generated always as (to_tsvector(language, name || ' ' || body)) stored,
  unique (ruleset_id, source_path),
  unique (id, ruleset_id),          -- alvo das FKs compostas (ADR-42)
  foreign key (ruleset_id, language)
    references public.rulesets (id, language) on update cascade,
  -- O pai é do mesmo sistema de regras.
  foreign key (parent_id, ruleset_id)
    references public.rule_entries (id, ruleset_id) on delete cascade
);

create index rule_entries_search_idx on public.rule_entries using gin (search);
create index rule_entries_parent_idx on public.rule_entries (parent_id);

alter table public.rule_entries enable row level security;

revoke all on table public.rule_entries from anon;
revoke insert, update, delete, truncate on table public.rule_entries from authenticated;

-- Quem joga uma campanha do sistema lê o livro dele (matriz de permissões).
create policy "rule_entries: membros de campanhas do sistema leem"
  on public.rule_entries for select to authenticated
  using (private.uses_ruleset(ruleset_id));
