-- Resolve uma sugestão de NPC da fila de aprovação (Fase 3): o nome citado numa anotação passa a
-- ser um participante do evento. O mestre liga o nome a um personagem que já existe (quando o
-- modelo escreveu o nome de outro jeito) ou cria um NPC novo com ele. Nada disso acontece sozinho.
--
-- O NPC novo nasce público: decisão do mestre da mesa (dezembro de 2026). Para um NPC secreto, o
-- mestre cria o NPC oculto antes e liga a sugestão a ele.
--
-- A função resolve de uma vez todas as sugestões com o mesmo nome nos eventos da campanha: duas
-- extrações da mesma anotação não pedem o mesmo trabalho duas vezes.
--
-- security invoker: roda com o JWT do mestre, e o RLS de characters, event_participants e
-- event_suggested_participants continua valendo. Devolve o id do personagem.
create function public.resolve_suggestion(p_event_id uuid, p_name text, p_character_id uuid default null)
returns uuid
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_campaign_id  uuid;
  v_character_id uuid := p_character_id;
begin
  -- Só o mestre vê as sugestões (RLS); a mesma mensagem para quem não pode e para o que não existe.
  select s.campaign_id into v_campaign_id
  from public.event_suggested_participants s
  where s.event_id = p_event_id and s.name = p_name;
  if v_campaign_id is null or not private.is_campaign_gm(v_campaign_id) then
    raise exception 'sugestão não encontrada' using errcode = '42501';
  end if;

  if v_character_id is null then
    insert into public.characters (campaign_id, kind, name, visibility)
    values (v_campaign_id, 'npc', btrim(p_name), 'public')
    returning id into v_character_id;
  end if;

  -- A chave composta recusa um personagem de outra campanha (ADR-42).
  insert into public.event_participants (event_id, character_id, campaign_id)
  select s.event_id, v_character_id, s.campaign_id
  from public.event_suggested_participants s
  where s.campaign_id = v_campaign_id and s.name = p_name
  on conflict (event_id, character_id) do nothing;

  delete from public.event_suggested_participants s
  where s.campaign_id = v_campaign_id and s.name = p_name;

  return v_character_id;
end;
$$;

revoke all on function public.resolve_suggestion(uuid, text, uuid) from public, anon;
grant execute on function public.resolve_suggestion(uuid, text, uuid) to authenticated;
