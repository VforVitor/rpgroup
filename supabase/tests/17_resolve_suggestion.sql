-- resolve_suggestion: o mestre transforma uma sugestão de NPC em participante, ligando a um
-- personagem que existe ou criando um NPC público. Resolve de uma vez as sugestões com o mesmo
-- nome na campanha.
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
--   p1    jogador da campanha A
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

insert into public.session_events (id, campaign_id, session_id, description) values
  ('f8000000-0000-4000-8000-000000000001', 'fa000000-0000-4000-8000-00000000000a', 'f5000000-0000-4000-8000-0000000000a1', 'Luta na ponte'),
  ('f8000000-0000-4000-8000-000000000002', 'fa000000-0000-4000-8000-00000000000a', 'f5000000-0000-4000-8000-0000000000a1', 'Luta na ponte, de novo'),
  ('f8000000-0000-4000-8000-000000000003', 'fb000000-0000-4000-8000-00000000000b', 'f5000000-0000-4000-8000-0000000000b1', 'Evento da B');

insert into public.characters (id, campaign_id, kind, owner_user_id, name, visibility) values
  ('f7000000-0000-4000-8000-000000000001', 'fa000000-0000-4000-8000-00000000000a', 'pc', 'f0000000-0000-4000-8000-000000000002', 'Kenji', 'public'),
  ('f7000000-0000-4000-8000-000000000002', 'fa000000-0000-4000-8000-00000000000a', 'npc', null, 'Vilão oculto', 'gm_only'),
  ('f7000000-0000-4000-8000-000000000003', 'fb000000-0000-4000-8000-00000000000b', 'npc', null, 'NPC da B', 'public');

insert into public.event_participants (event_id, character_id, campaign_id) values
  ('f8000000-0000-4000-8000-000000000001', 'f7000000-0000-4000-8000-000000000001', 'fa000000-0000-4000-8000-00000000000a');

insert into public.event_suggested_participants (event_id, campaign_id, name) values
  ('f8000000-0000-4000-8000-000000000001', 'fa000000-0000-4000-8000-00000000000a', 'Itachi'),
  ('f8000000-0000-4000-8000-000000000002', 'fa000000-0000-4000-8000-00000000000a', 'Itachi'),
  ('f8000000-0000-4000-8000-000000000001', 'fa000000-0000-4000-8000-00000000000a', 'Gato'),
  ('f8000000-0000-4000-8000-000000000001', 'fa000000-0000-4000-8000-00000000000a', 'Kenjii'),
  ('f8000000-0000-4000-8000-000000000001', 'fa000000-0000-4000-8000-00000000000a', 'Zabuza'),
  ('f8000000-0000-4000-8000-000000000003', 'fb000000-0000-4000-8000-00000000000b', 'Itachi');

select plan(16);

-- Quem não é o mestre da campanha não resolve
select pg_temp.login_as('f0000000-0000-4000-8000-000000000002');
select throws_ok($$ select public.resolve_suggestion('f8000000-0000-4000-8000-000000000001', 'Itachi') $$,
  '42501', null, 'o jogador não resolve sugestões');
select pg_temp.login_as('f0000000-0000-4000-8000-000000000004');
select throws_ok($$ select public.resolve_suggestion('f8000000-0000-4000-8000-000000000001', 'Itachi') $$,
  '42501', null, 'o mestre de outra campanha não resolve as sugestões da A');
reset role;
select is((select count(*)::int from public.event_suggested_participants), 6, 'nenhuma sugestão saiu');
select is((select count(*)::int from public.characters where campaign_id in ('fa000000-0000-4000-8000-00000000000a', 'fb000000-0000-4000-8000-00000000000b')), 3,
  'nenhum personagem foi criado');

-- Criar um NPC
select pg_temp.login_as('f0000000-0000-4000-8000-000000000001');
create temp table created (id uuid);
select lives_ok($$ insert into created select public.resolve_suggestion('f8000000-0000-4000-8000-000000000001', 'Itachi') $$,
  'o mestre cria um NPC a partir da sugestão');
select is((select kind::text || ' ' || visibility::text || ' ' || name || ' ' || (owner_user_id is null)::text
  from public.characters where id = (select id from created)), 'npc public Itachi true',
  'o NPC novo é da campanha, público e sem dono');
select is((select array_agg(event_id order by event_id) from public.event_participants where character_id = (select id from created)),
  array['f8000000-0000-4000-8000-000000000001', 'f8000000-0000-4000-8000-000000000002']::uuid[],
  'o NPC vira participante de todos os eventos da campanha que sugeriam o mesmo nome');
select is((select count(*)::int from public.event_suggested_participants where name = 'Itachi'), 0,
  'as sugestões com esse nome saem da campanha A');
reset role;
select is((select count(*)::int from public.event_suggested_participants where name = 'Itachi'), 1,
  'a sugestão com o mesmo nome na campanha B fica');

-- Ligar a um personagem que já existe
select pg_temp.login_as('f0000000-0000-4000-8000-000000000001');
select is(public.resolve_suggestion('f8000000-0000-4000-8000-000000000001', 'Gato', 'f7000000-0000-4000-8000-000000000002'),
  'f7000000-0000-4000-8000-000000000002'::uuid, 'o mestre liga a sugestão ao NPC oculto que já existe');
select is((select count(*)::int from public.event_participants
  where event_id = 'f8000000-0000-4000-8000-000000000001' and character_id = 'f7000000-0000-4000-8000-000000000002'), 1,
  'o NPC oculto vira participante');
select is((select count(*)::int from public.characters where name = 'Gato'), 0, 'ligar não cria personagem');
select lives_ok($$ select public.resolve_suggestion('f8000000-0000-4000-8000-000000000001', 'Kenjii', 'f7000000-0000-4000-8000-000000000001') $$,
  'ligar a um personagem que já participa do evento não dá erro');

-- Tudo ou nada
select throws_ok($$ select public.resolve_suggestion('f8000000-0000-4000-8000-000000000001', 'Zabuza', 'f7000000-0000-4000-8000-000000000003') $$,
  '42501', null, 'um personagem de outra campanha é recusado: o mestre da A nem o vê (RLS), e a chave composta também recusaria (ADR-42)');
select is((select count(*)::int from public.event_suggested_participants where name = 'Zabuza'), 1,
  'quando a ligação falha, a sugestão fica');
select throws_ok($$ select public.resolve_suggestion('f8000000-0000-4000-8000-000000000001', 'Ninguém') $$,
  '42501', null, 'uma sugestão que não existe dá o mesmo erro');

select * from finish();
rollback;
