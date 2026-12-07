-- Salva um personagem e as técnicas dele numa transação só: se uma técnica falhar, o personagem
-- também não fica (ADR-51). security invoker: o RLS de characters e character_techniques decide
-- quem salva o quê (ADR-47, ADR-49). A função também confere o que a chave estrangeira não
-- confere (docs/arquitetura.md, 3.9): cada técnica aponta para uma entrada do sistema de regras
-- da campanha, visível para quem chama.
create function public.create_character(
  p_campaign_id   uuid,
  p_kind          public.character_kind,
  p_owner_user_id uuid,
  p_name          text,
  p_visibility    public.visibility,
  p_sheet         jsonb,
  p_techniques    jsonb
)
returns uuid
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_ruleset_id   uuid;
  v_character_id uuid;
  v_technique    jsonb;
begin
  -- O RLS só mostra a campanha a quem participa dela.
  select c.ruleset_id into v_ruleset_id from public.campaigns c where c.id = p_campaign_id;
  if v_ruleset_id is null then
    raise exception 'campanha não encontrada' using errcode = '42501';
  end if;

  if jsonb_typeof(coalesce(p_techniques, '[]'::jsonb)) <> 'array' then
    raise exception 'técnicas inválidas' using errcode = '22023';
  end if;

  insert into public.characters (campaign_id, kind, owner_user_id, name, visibility, sheet)
  values (p_campaign_id, p_kind, p_owner_user_id, btrim(p_name), p_visibility, p_sheet)
  returning id into v_character_id;

  for v_technique in select value from jsonb_array_elements(coalesce(p_techniques, '[]'::jsonb)) loop
    if not exists (
      select 1 from public.rule_entries e
      where e.id = (v_technique->>'entryId')::uuid and e.ruleset_id = v_ruleset_id
    ) then
      raise exception 'técnica fora do sistema da campanha' using errcode = '22023';
    end if;

    insert into public.character_techniques (character_id, campaign_id, entry_id, custom_name, power_level, notes)
    values (
      v_character_id,
      p_campaign_id,
      (v_technique->>'entryId')::uuid,
      nullif(btrim(v_technique->>'customName'), ''),
      (v_technique->>'powerLevel')::int,
      nullif(btrim(v_technique->>'notes'), '')
    );
  end loop;

  return v_character_id;
end;
$$;

revoke all on function public.create_character(uuid, public.character_kind, uuid, text, public.visibility, jsonb, jsonb) from public, anon;
grant execute on function public.create_character(uuid, public.character_kind, uuid, text, public.visibility, jsonb, jsonb) to authenticated;
