-- Grava o que a extração de uma anotação propôs (ADR-22, ADR-53), numa transação só: os eventos,
-- os participantes ligados a personagens, as sugestões de NPC e o resumo da sessão. Se algo
-- falhar, nada fica gravado pela metade.
--
-- security invoker: roda com o JWT do mestre, e o RLS das tabelas continua valendo. Os eventos
-- nascem 'proposed' e 'gm_only' e o resumo nasce 'proposed', pelos padrões das tabelas: a função
-- não escolhe status nem visibilidade, e quem chama também não (ADR-33).
--
-- p_events: [{ "description": "...", "characterIds": [uuid, ...], "suggestedNames": ["...", ...] }]
-- O resumo (p_summary) é opcional. Se a sessão já tem um resumo aprovado, ele fica como está; um
-- resumo proposto ou descartado é substituído e volta a ser proposto.
--
-- Devolve { "eventIds": [...], "summary": "created" | "replaced" | "kept_approved" | "none" }.
create function public.save_extraction(p_document_id uuid, p_summary text, p_events jsonb)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_campaign_id uuid;
  v_session_id  uuid;
  v_event       jsonb;
  v_event_id    uuid;
  v_event_ids   uuid[] := '{}';
  v_status      public.review_status;
  v_summary     text;
begin
  -- O RLS mostra a anotação ao mestre e ao autor; só o mestre extrai (ADR-53).
  select d.campaign_id, d.session_id into v_campaign_id, v_session_id
  from public.campaign_documents d where d.id = p_document_id;
  if v_campaign_id is null or not private.is_campaign_gm(v_campaign_id) then
    raise exception 'anotação não encontrada' using errcode = '42501';
  end if;

  if jsonb_typeof(coalesce(p_events, '[]'::jsonb)) <> 'array' then
    raise exception 'eventos inválidos' using errcode = '22023';
  end if;

  for v_event in select value from jsonb_array_elements(coalesce(p_events, '[]'::jsonb)) loop
    -- jsonb_typeof de uma chave ausente é null, e null <> 'string' não é verdadeiro: daí o coalesce.
    if jsonb_typeof(v_event) <> 'object'
      or coalesce(jsonb_typeof(v_event->'description'), '') <> 'string'
      or jsonb_typeof(coalesce(v_event->'characterIds', '[]'::jsonb)) <> 'array'
      or jsonb_typeof(coalesce(v_event->'suggestedNames', '[]'::jsonb)) <> 'array' then
      raise exception 'evento inválido' using errcode = '22023';
    end if;

    insert into public.session_events (campaign_id, session_id, description, source_document_id)
    values (v_campaign_id, v_session_id, btrim(v_event->>'description'), p_document_id)
    returning id into v_event_id;
    v_event_ids := v_event_ids || v_event_id;

    -- A chave composta recusa um personagem de outra campanha (ADR-42).
    insert into public.event_participants (event_id, character_id, campaign_id)
    select distinct v_event_id, c.value::uuid, v_campaign_id
    from jsonb_array_elements_text(coalesce(v_event->'characterIds', '[]'::jsonb)) c;

    insert into public.event_suggested_participants (event_id, campaign_id, name)
    select distinct v_event_id, v_campaign_id, btrim(n.value)
    from jsonb_array_elements_text(coalesce(v_event->'suggestedNames', '[]'::jsonb)) n;
  end loop;

  v_summary := nullif(btrim(coalesce(p_summary, '')), '');
  if v_summary is null then
    return jsonb_build_object('eventIds', to_jsonb(v_event_ids), 'summary', 'none');
  end if;

  select s.status into v_status from public.session_summaries s where s.session_id = v_session_id for update;
  if not found then
    insert into public.session_summaries (session_id, campaign_id, content) values (v_session_id, v_campaign_id, v_summary);
    return jsonb_build_object('eventIds', to_jsonb(v_event_ids), 'summary', 'created');
  elsif v_status = 'approved' then
    return jsonb_build_object('eventIds', to_jsonb(v_event_ids), 'summary', 'kept_approved');
  else
    update public.session_summaries set content = v_summary, status = 'proposed' where session_id = v_session_id;
    return jsonb_build_object('eventIds', to_jsonb(v_event_ids), 'summary', 'replaced');
  end if;
end;
$$;

revoke all on function public.save_extraction(uuid, text, jsonb) from public, anon;
grant execute on function public.save_extraction(uuid, text, jsonb) to authenticated;
