-- Aplica uma mudança na ficha e nas técnicas de um personagem e grava o histórico, numa transação
-- só (ADR-54). Depois da criação, esta é a única forma de mudar a ficha ou tirar uma técnica: o
-- RLS não dá a ninguém update em characters nem delete em character_techniques, então toda
-- mudança fica no histórico.
--
-- security definer, como a create_campaign e a join_campaign (ADR-43, ADR-50), porque escreve onde
-- quem chama não escreve direto. A permissão é a da matriz: o mestre da campanha muda qualquer
-- personagem; o jogador, só o próprio PC, numa campanha de que participa. Quem não pode recebe o
-- mesmo erro de quem pede um personagem que não existe.
--
-- A ficha nova chega já validada pelo módulo do sistema na API (ADR-51).
create function public.apply_character_change(
  p_character_id         uuid,
  p_session_id           uuid,
  p_reason               text,
  p_sheet                jsonb,
  p_add_techniques       jsonb,
  p_remove_technique_ids uuid[]
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user_id       uuid := (select auth.uid());
  v_character     public.characters%rowtype;
  v_ruleset_id    uuid;
  v_technique     jsonb;
  v_added         jsonb := '[]'::jsonb;
  v_removed       jsonb := '[]'::jsonb;
  v_removed_count int := 0;
  v_to_remove     int := coalesce(cardinality(array(select distinct unnest(p_remove_technique_ids))), 0);
  v_change_id     uuid;
begin
  if v_user_id is null then
    raise exception 'usuário não autenticado' using errcode = '42501';
  end if;

  select * into v_character from public.characters c where c.id = p_character_id;
  if not found or not (
    private.is_campaign_gm(v_character.campaign_id)
    or (
      v_character.kind = 'pc'
      and v_character.owner_user_id = v_user_id
      and private.is_campaign_member(v_character.campaign_id)
    )
  ) then
    raise exception 'personagem não encontrado' using errcode = '42501';
  end if;

  if char_length(btrim(coalesce(p_reason, ''))) not between 1 and 500 then
    raise exception 'motivo inválido' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_add_techniques, '[]'::jsonb)) <> 'array' then
    raise exception 'técnicas inválidas' using errcode = '22023';
  end if;
  if p_sheet is null and jsonb_array_length(coalesce(p_add_techniques, '[]'::jsonb)) = 0 and v_to_remove = 0 then
    raise exception 'nenhuma mudança' using errcode = '22023';
  end if;

  select c.ruleset_id into v_ruleset_id from public.campaigns c where c.id = v_character.campaign_id;

  if v_to_remove > 0 then
    with gone as (
      delete from public.character_techniques t
      where t.character_id = v_character.id and t.id = any (p_remove_technique_ids)
      returning t.entry_id, t.custom_name, t.power_level
    )
    select
      coalesce(jsonb_agg(jsonb_build_object('entryId', entry_id, 'customName', custom_name, 'powerLevel', power_level)), '[]'::jsonb),
      count(*)
    into v_removed, v_removed_count
    from gone;
    if v_removed_count <> v_to_remove then
      raise exception 'técnica não é do personagem' using errcode = '22023';
    end if;
  end if;

  for v_technique in select value from jsonb_array_elements(coalesce(p_add_techniques, '[]'::jsonb)) loop
    -- O que a chave estrangeira não confere: a entrada é do sistema de regras da campanha.
    if not exists (
      select 1 from public.rule_entries e
      where e.id = (v_technique->>'entryId')::uuid and e.ruleset_id = v_ruleset_id
    ) then
      raise exception 'técnica fora do sistema da campanha' using errcode = '22023';
    end if;
    insert into public.character_techniques (character_id, campaign_id, entry_id, custom_name, power_level, notes)
    values (
      v_character.id,
      v_character.campaign_id,
      (v_technique->>'entryId')::uuid,
      nullif(btrim(v_technique->>'customName'), ''),
      (v_technique->>'powerLevel')::int,
      nullif(btrim(v_technique->>'notes'), '')
    );
    v_added := v_added || jsonb_build_array(jsonb_build_object(
      'entryId', v_technique->>'entryId',
      'customName', nullif(btrim(v_technique->>'customName'), ''),
      'powerLevel', (v_technique->>'powerLevel')::int
    ));
  end loop;

  if p_sheet is not null then
    update public.characters c set sheet = p_sheet where c.id = v_character.id;
  end if;

  insert into public.character_changes (character_id, campaign_id, session_id, changed_by, reason, change)
  values (
    v_character.id,
    v_character.campaign_id,
    p_session_id,
    v_user_id,
    btrim(p_reason),
    jsonb_build_object(
      'sheetBefore', case when p_sheet is null then null else v_character.sheet end,
      'sheetAfter', p_sheet,
      'techniquesAdded', v_added,
      'techniquesRemoved', v_removed
    )
  )
  returning id into v_change_id;

  return v_change_id;
end;
$$;

revoke all on function public.apply_character_change(uuid, uuid, text, jsonb, jsonb, uuid[]) from public, anon;
grant execute on function public.apply_character_change(uuid, uuid, text, jsonb, jsonb, uuid[]) to authenticated;
