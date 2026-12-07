-- A busca também acha a entrada pelo nome que o jogador deu à técnica (ADR-30): "Kaminari Dama"
-- devolve o efeito Canhão, com as técnicas que bateram na coluna techniques.
-- O tipo de retorno muda (coluna nova), e create or replace não troca o tipo: a função é
-- recriada. A coluna nova é só acrescentada, então a API publicada antes desta migração continua
-- lendo a resposta (ADR-45: migrações antes do código).
-- Continua security invoker (ADR-14): o RLS de rule_entries, characters e character_techniques
-- decide o que cada um vê. O jogador nunca vê as técnicas de um NPC oculto.
drop function public.search_rule_entries(text, integer);

create function public.search_rule_entries(p_query text, p_limit integer default 20)
returns table (id uuid, kind text, name text, source text, source_path text, data jsonb, body text, techniques jsonb)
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
  -- Técnicas visíveis a quem chama cujo nome personalizado começa com a consulta, por entrada.
  t as (
    select
      ct.entry_id,
      jsonb_agg(
        jsonb_build_object('customName', ct.custom_name, 'character', c.name)
        order by ct.custom_name, c.name
      ) as techniques,
      bool_or(extensions.unaccent('extensions.unaccent'::regdictionary, lower(ct.custom_name)) = q.folded) as exact
    from public.character_techniques ct
    join public.characters c on c.id = ct.character_id
    cross join q
    where char_length(q.text) between 1 and 100
      and starts_with(extensions.unaccent('extensions.unaccent'::regdictionary, lower(ct.custom_name)), q.folded)
    group by ct.entry_id
  ),
  e as (
    select r.*, extensions.unaccent('extensions.unaccent'::regdictionary, lower(r.name)) as folded_name
    from public.rule_entries r
  )
  select e.id, e.kind, e.name, e.source, e.source_path, e.data, e.body, coalesce(t.techniques, '[]'::jsonb)
  from e
  cross join q
  left join t on t.entry_id = e.id
  where char_length(q.text) between 1 and 100
    and (
      starts_with(e.folded_name, q.folded)
      or e.search @@ websearch_to_tsquery(e.language, q.text)
      or t.entry_id is not null
    )
  order by
    (e.folded_name = q.folded or coalesce(t.exact, false)) desc,
    (starts_with(e.folded_name, q.folded) or t.entry_id is not null) desc,
    ts_rank(e.search, websearch_to_tsquery(e.language, q.text)) desc,
    e.name
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
$$;

revoke all on function public.search_rule_entries(text, integer) from public, anon;
grant execute on function public.search_rule_entries(text, integer) to authenticated;
