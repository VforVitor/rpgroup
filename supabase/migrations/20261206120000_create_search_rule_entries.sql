-- Busca direta nas entradas do livro, sem LLM (docs/arquitetura.md, 6.1).
-- security invoker (ADR-14): roda com as permissões de quem chama, então o RLS de rule_entries
-- decide o que cada um vê. A função só ordena e limita; nunca amplia o acesso.
--
-- Ordem: nome igual à consulta, depois nomes que começam com ela, depois a busca textual no
-- idioma de cada sistema de regras (ADR-27), pela relevância.
create function public.search_rule_entries(p_query text, p_limit integer default 20)
returns table (id uuid, kind text, name text, source text, source_path text, data jsonb, body text)
language sql
stable
security definer
set search_path = ''
as $$
  with q as (
    select lower(btrim(p_query)) as text
  )
  select e.id, e.kind, e.name, e.source, e.source_path, e.data, e.body
  from public.rule_entries e
  cross join q
  where char_length(q.text) between 1 and 100
    and (
      starts_with(lower(e.name), q.text)
      or e.search @@ websearch_to_tsquery(e.language, q.text)
    )
  order by
    lower(e.name) = q.text desc,
    starts_with(lower(e.name), q.text) desc,
    ts_rank(e.search, websearch_to_tsquery(e.language, q.text)) desc,
    e.name
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
$$;

revoke all on function public.search_rule_entries(text, integer) from public, anon;
grant execute on function public.search_rule_entries(text, integer) to authenticated;
