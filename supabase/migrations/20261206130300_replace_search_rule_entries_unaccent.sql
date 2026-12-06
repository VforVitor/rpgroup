-- A busca compara os nomes sem acentos e sem diferença de maiúsculas (ADR-46). O texto já é
-- comparado sem acentos pela configuração de busca do sistema de regras.
-- Continua security invoker (ADR-14): o RLS de rule_entries decide o que cada um vê.
-- unaccent recebe o dicionário pelo nome completo porque search_path é vazio.
create or replace function public.search_rule_entries(p_query text, p_limit integer default 20)
returns table (id uuid, kind text, name text, source text, source_path text, data jsonb, body text)
language sql
stable
security invoker
set search_path = ''
as $$
  with q as (
    select
      btrim(p_query) as text,
      extensions.unaccent('extensions.unaccent'::regdictionary, lower(btrim(p_query))) as folded
  ),
  e as (
    select r.*, extensions.unaccent('extensions.unaccent'::regdictionary, lower(r.name)) as folded_name
    from public.rule_entries r
  )
  select e.id, e.kind, e.name, e.source, e.source_path, e.data, e.body
  from e
  cross join q
  where char_length(q.text) between 1 and 100
    and (
      starts_with(e.folded_name, q.folded)
      or e.search @@ websearch_to_tsquery(e.language, q.text)
    )
  order by
    e.folded_name = q.folded desc,
    starts_with(e.folded_name, q.folded) desc,
    ts_rank(e.search, websearch_to_tsquery(e.language, q.text)) desc,
    e.name
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
$$;

revoke all on function public.search_rule_entries(text, integer) from public, anon;
grant execute on function public.search_rule_entries(text, integer) to authenticated;
