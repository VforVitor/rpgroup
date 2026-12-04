-- Sistemas de regras. Dados de referência: escritos só por migrações e pelo script de ingestão.
create table public.rulesets (
  id       uuid primary key default gen_random_uuid(),
  name     text not null unique,
  language regconfig not null default 'portuguese'  -- idioma da busca textual (ADR-27)
);

alter table public.rulesets enable row level security;

revoke all on table public.rulesets from anon;
revoke insert, update, delete on table public.rulesets from authenticated;

-- Todo usuário autenticado vê os sistemas, para escolher um ao criar a campanha.
create policy "rulesets: ler todos"
  on public.rulesets for select to authenticated
  using (true);
-- TREINO: edição proibida de migração já commitada.
