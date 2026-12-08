-- save_extraction e as sugestões de NPC: só o mestre grava o que a extração propôs, tudo numa
-- transação, e tudo nasce proposto e oculto, mesmo que a entrada peça outra coisa.
begin;
create extension if not exists pgtap with schema extensions;

create function pg_temp.login_as(p_user_id uuid) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user_id, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

-- Fixtures, criadas como postgres. Tudo é desfeito pelo rollback no fim do arquivo.
--   gm_a  mestre da campanha A
--   p1    jogador da campanha A, autor da anotação da A
--   gm_b  mestre da campanha B, sem nada na A
insert into auth.users (id, email) values
  ('f0000000-0000-4000-8000-000000000001', 'gm_a@test.local'),
  ('f0000000-0000-4000-8000-000000000002', 'p1@test.local'),
  ('f0000000-0000-4000-8000-000000000004', 'gm_b@test.local');

insert into public.campaigns (id, ruleset_id, name)
select v.id, r.id, v.name
from public.rulesets r,
     (values ('fa000000-0000-4000-8000-00000000000a'::uuid, 'Fixture A'),
             ('fb000000-0000-4000-8000-00000000000b'::uuid, 'Fixture B')) v (id, name)
where r.name = 'Naruto Shinobi no Sho';

insert into public.campaign_members (campaign_id, user_id, role) values
  ('fa000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000001', 'gm'),
  ('fa000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000002', 'player'),
  ('fb000000-0000-4000-8000-00000000000b', 'f0000000-0000-4000-8000-000000000004', 'gm');

insert into public.sessions (id, campaign_id, number) values
  ('f5000000-0000-4000-8000-0000000000a1', 'fa000000-0000-4000-8000-00000000000a', 1),
  ('f5000000-0000-4000-8000-0000000000b1', 'fb000000-0000-4000-8000-00000000000b', 1);

insert into public.campaign_documents (id, campaign_id, session_id, content, created_by) values
  ('f6000000-0000-4000-8000-0000000000a1', 'fa000000-0000-4000-8000-00000000000a', 'f5000000-0000-4000-8000-0000000000a1',
   'Anotação do p1', 'f0000000-0000-4000-8000-000000000002'),
  ('f6000000-0000-4000-8000-0000000000b1', 'fb000000-0000-4000-8000-00000000000b', 'f5000000-0000-4000-8000-0000000000b1',
   'Anotação da B', 'f0000000-0000-4000-8000-000000000004');

insert into public.characters (id, campaign_id, kind, owner_user_id, name, visibility) values
  ('f7000000-0000-4000-8000-000000000001', 'fa000000-0000-4000-8000-00000000000a', 'pc', 'f0000000-0000-4000-8000-000000000002', 'Kenji', 'public'),
  ('f7000000-0000-4000-8000-000000000002', 'fa000000-0000-4000-8000-00000000000a', 'npc', null, 'Vilão oculto', 'gm_only'),
  ('f7000000-0000-4000-8000-000000000003', 'fb000000-0000-4000-8000-00000000000b', 'npc', null, 'NPC da B', 'public');

-- O resultado da primeira gravação, para os testes seguintes.
create temp table result (value jsonb);
grant all on result to authenticated;

select plan(28);

-- O mestre grava; tudo nasce proposto e oculto, mesmo pedindo outra coisa
select pg_temp.login_as('f0000000-0000-4000-8000-000000000001');
select lives_ok($$ insert into result select public.save_extraction(
  'f6000000-0000-4000-8000-0000000000a1',
  '  Kenji lutou na ponte.  ',
  '[{"description": " Luta na ponte ", "status": "approved", "visibility": "public",
     "characterIds": ["f7000000-0000-4000-8000-000000000001", "f7000000-0000-4000-8000-000000000002", "f7000000-0000-4000-8000-000000000001"],
     "suggestedNames": [" Itachi ", "Itachi", "Zabuza"]},
    {"description": "Chegada à vila"}]'::jsonb) $$,
  'o mestre grava os eventos e o resumo propostos');
select is((select value->>'summary' from result), 'created', 'o resumo foi criado');
select is((select jsonb_array_length(value->'eventIds') from result), 2, 'devolve os ids dos dois eventos');
select is((select array_agg(status::text || ' ' || visibility::text) from public.session_events), array['proposed gm_only', 'proposed gm_only'],
  'os eventos nascem propostos e ocultos, mesmo com status e visibilidade na entrada (ADR-33)');
select is((select array_agg(description order by created_at) from public.session_events
  where session_id = 'f5000000-0000-4000-8000-0000000000a1' and source_document_id = 'f6000000-0000-4000-8000-0000000000a1'),
  array['Luta na ponte', 'Chegada à vila'], 'os eventos ficam na sessão da anotação, com a origem, em ordem e sem espaços nas pontas');
select is((select array_agg(p.character_id order by p.character_id) from public.event_participants p
  join public.session_events e on e.id = p.event_id where e.description = 'Luta na ponte'),
  array['f7000000-0000-4000-8000-000000000001', 'f7000000-0000-4000-8000-000000000002']::uuid[],
  'os participantes ficam ligados, sem repetir');
select is((select array_agg(s.name order by s.name) from public.event_suggested_participants s
  join public.session_events e on e.id = s.event_id where e.description = 'Luta na ponte'),
  array['Itachi', 'Zabuza'], 'as sugestões de NPC ficam guardadas, sem espaços e sem repetir');
select is((select count(*)::int from public.characters), 2, 'nenhum personagem é criado (só os dois da A, que o mestre vê)');
select is((select status::text || ': ' || content from public.session_summaries), 'proposed: Kenji lutou na ponte.',
  'o resumo nasce proposto, sem espaços nas pontas');

-- O resumo
update public.session_summaries set status = 'rejected';
select is(public.save_extraction('f6000000-0000-4000-8000-0000000000a1', 'Resumo novo', '[]')->>'summary', 'replaced',
  'um resumo descartado é substituído');
select is((select status::text || ': ' || content from public.session_summaries), 'proposed: Resumo novo',
  'o resumo substituído volta a ser proposto');
update public.session_summaries set status = 'approved';
select is(public.save_extraction('f6000000-0000-4000-8000-0000000000a1', 'Outro resumo', '[]')->>'summary', 'kept_approved',
  'um resumo aprovado fica como está');
select is((select status::text || ': ' || content from public.session_summaries), 'approved: Resumo novo',
  'o resumo aprovado não muda');
select is(public.save_extraction('f6000000-0000-4000-8000-0000000000a1', '  ', '[]')->>'summary', 'none',
  'sem resumo, nada muda no resumo');

-- Tudo ou nada
select throws_ok($$ select public.save_extraction('f6000000-0000-4000-8000-0000000000a1', 'Não grava',
  '[{"description": "Válido"}, {"description": "Com NPC da B", "characterIds": ["f7000000-0000-4000-8000-000000000003"]}]') $$,
  '23503', null, 'um personagem de outra campanha é recusado (ADR-42)');
select throws_ok($$ select public.save_extraction('f6000000-0000-4000-8000-0000000000a1', 'Não grava',
  '[{"description": "Válido"}, {"description": "   "}]') $$,
  '23514', null, 'um evento em branco é recusado');
select is((select count(*)::int from public.session_events where description = 'Válido'), 0,
  'quando um evento falha, os anteriores da mesma chamada também não ficam');
select throws_ok($$ select public.save_extraction('f6000000-0000-4000-8000-0000000000a1', null, '{"description": "Não é lista"}') $$,
  '22023', null, 'eventos que não são uma lista são recusados');
select throws_ok($$ select public.save_extraction('f6000000-0000-4000-8000-0000000000a1', null, '[{"characterIds": []}]') $$,
  '22023', null, 'evento sem descrição é recusado');
select throws_ok($$ select public.save_extraction('f6000000-0000-4000-8000-0000000000a1', null, '[{"description": "X", "suggestedNames": "Itachi"}]') $$,
  '22023', null, 'sugestões que não são uma lista são recusadas');

-- Só o mestre da campanha da anotação
select throws_ok($$ select public.save_extraction('f6000000-0000-4000-8000-0000000000b1', null, '[]') $$,
  '42501', null, 'o mestre da A não extrai uma anotação da B');
select pg_temp.login_as('f0000000-0000-4000-8000-000000000002');
select throws_ok($$ select public.save_extraction('f6000000-0000-4000-8000-0000000000a1', 'Do jogador', '[{"description": "Do jogador"}]') $$,
  '42501', null, 'o jogador não extrai, nem a anotação que ele mesmo enviou (ADR-53)');
select pg_temp.login_as('f0000000-0000-4000-8000-000000000004');
select throws_ok($$ select public.save_extraction('f6000000-0000-4000-8000-0000000000a1', null, '[]') $$,
  '42501', null, 'o mestre de outra campanha não extrai');

-- As sugestões de NPC são só do mestre
select is((select count(*)::int from public.event_suggested_participants), 0, 'o mestre de outra campanha não vê as sugestões');
select pg_temp.login_as('f0000000-0000-4000-8000-000000000001');
update public.session_events set status = 'approved', visibility = 'public' where description = 'Luta na ponte';
select pg_temp.login_as('f0000000-0000-4000-8000-000000000002');
select is((select count(*)::int from public.event_suggested_participants), 0,
  'o jogador não vê as sugestões, nem num evento aprovado e público');
select throws_ok($$ insert into public.event_suggested_participants (event_id, campaign_id, name)
  select id, campaign_id, 'Do jogador' from public.session_events $$,
  '42501', null, 'o jogador não grava sugestão');
delete from public.event_suggested_participants;
reset role;
select is((select count(*)::int from public.event_suggested_participants), 2, 'o jogador não apaga sugestão');

delete from public.session_events where description = 'Luta na ponte';
select is((select count(*)::int from public.event_suggested_participants), 0, 'apagar o evento apaga as sugestões dele');

select * from finish();
rollback;
