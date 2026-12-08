-- Eventos, participantes e resumos de sessão (ADR-22, ADR-33): tudo nasce proposto, os eventos
-- nascem ocultos, e só o mestre grava. Os jogadores veem só o que foi aprovado (e, nos eventos,
-- publicado).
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
--   p1    jogador da campanha A, dono do PC Kenji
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
  ('f5000000-0000-4000-8000-0000000000a2', 'fa000000-0000-4000-8000-00000000000a', 2),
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

select plan(35);

-- Eventos: o mestre grava, e tudo nasce proposto e oculto
select pg_temp.login_as('f0000000-0000-4000-8000-000000000001');
select lives_ok($$ insert into public.session_events (campaign_id, session_id, description, source_document_id)
  values ('fa000000-0000-4000-8000-00000000000a', 'f5000000-0000-4000-8000-0000000000a1', 'Luta na ponte', 'f6000000-0000-4000-8000-0000000000a1') $$,
  'mestre grava um evento ligado à anotação de origem');
select is((select status::text || ' ' || visibility::text from public.session_events where description = 'Luta na ponte'),
  'proposed gm_only', 'o evento nasce proposto e oculto (ADR-33)');
select throws_ok($$ insert into public.session_events (campaign_id, session_id, description, status)
  values ('fa000000-0000-4000-8000-00000000000a', 'f5000000-0000-4000-8000-0000000000a1', 'Já aprovado', 'approved') $$,
  '42501', null, 'nem o mestre grava um evento já aprovado');
select throws_ok($$ insert into public.session_events (campaign_id, session_id, description, visibility)
  values ('fa000000-0000-4000-8000-00000000000a', 'f5000000-0000-4000-8000-0000000000a1', 'Já público', 'public') $$,
  '42501', null, 'nem o mestre grava um evento já público');
select throws_ok($$ insert into public.session_events (campaign_id, session_id, description)
  values ('fa000000-0000-4000-8000-00000000000a', 'f5000000-0000-4000-8000-0000000000b1', 'Sessão da B') $$,
  '23503', null, 'a sessão do evento é da mesma campanha (ADR-42)');
select throws_ok($$ insert into public.session_events (campaign_id, session_id, description, source_document_id)
  values ('fa000000-0000-4000-8000-00000000000a', 'f5000000-0000-4000-8000-0000000000a1', 'Origem da B', 'f6000000-0000-4000-8000-0000000000b1') $$,
  '23503', null, 'a anotação de origem é da mesma campanha (ADR-42)');
select throws_ok($$ insert into public.session_events (campaign_id, session_id, description)
  values ('fa000000-0000-4000-8000-00000000000a', 'f5000000-0000-4000-8000-0000000000a1', '  ') $$,
  '23514', null, 'evento em branco é recusado');
select lives_ok($$ insert into public.session_events (campaign_id, session_id, description)
  values ('fa000000-0000-4000-8000-00000000000a', 'f5000000-0000-4000-8000-0000000000a1', 'Segredo do vilão') $$,
  'mestre grava um segundo evento');
select throws_ok($$ update public.session_events set session_id = 'f5000000-0000-4000-8000-0000000000a2' where description = 'Luta na ponte' $$,
  '42501', null, 'o evento não muda de sessão');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000002');
select throws_ok($$ insert into public.session_events (campaign_id, session_id, description)
  values ('fa000000-0000-4000-8000-00000000000a', 'f5000000-0000-4000-8000-0000000000a1', 'Do jogador') $$,
  '42501', null, 'jogador não grava evento');
select pg_temp.login_as('f0000000-0000-4000-8000-000000000004');
select throws_ok($$ insert into public.session_events (campaign_id, session_id, description)
  values ('fa000000-0000-4000-8000-00000000000a', 'f5000000-0000-4000-8000-0000000000a1', 'Da B') $$,
  '42501', null, 'mestre de outra campanha não grava evento');

-- Eventos: o que o jogador vê
select pg_temp.login_as('f0000000-0000-4000-8000-000000000002');
select is((select count(*)::int from public.session_events), 0, 'jogador não vê evento proposto');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000001');
update public.session_events set visibility = 'public' where description = 'Luta na ponte';
select pg_temp.login_as('f0000000-0000-4000-8000-000000000002');
select is((select count(*)::int from public.session_events), 0, 'jogador não vê evento público ainda não aprovado');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000001');
update public.session_events set status = 'approved' where description in ('Luta na ponte', 'Segredo do vilão');
select pg_temp.login_as('f0000000-0000-4000-8000-000000000002');
select is((select array_agg(description) from public.session_events), array['Luta na ponte'],
  'jogador vê o evento aprovado e público, e não o aprovado e oculto');

update public.session_events set description = 'Mudado pelo jogador', status = 'rejected' where description = 'Luta na ponte';
delete from public.session_events;
reset role;
select is((select count(*)::int from public.session_events where description = 'Luta na ponte' and status = 'approved'), 1,
  'jogador não altera nem apaga evento');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000004');
select is((select count(*)::int from public.session_events), 0, 'mestre de outra campanha não vê os eventos');
update public.session_events set status = 'rejected';
reset role;
select is((select count(*)::int from public.session_events where status = 'approved'), 2, 'mestre de outra campanha não altera os eventos');

-- Participantes
select pg_temp.login_as('f0000000-0000-4000-8000-000000000001');
select lives_ok($$ insert into public.event_participants (event_id, character_id, campaign_id)
  select e.id, c.id, e.campaign_id from public.session_events e, public.characters c
  where e.description = 'Luta na ponte' and c.campaign_id = e.campaign_id $$,
  'mestre liga o PC e o NPC oculto ao evento');
select throws_ok($$ insert into public.event_participants (event_id, character_id, campaign_id)
  select e.id, 'f7000000-0000-4000-8000-000000000003', e.campaign_id from public.session_events e where e.description = 'Luta na ponte' $$,
  '23503', null, 'não liga um personagem de outra campanha (ADR-42)');
select is((select count(*)::int from public.event_participants), 2, 'mestre vê os dois participantes');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000002');
-- Sem juntar com characters: a própria política de event_participants precisa esconder o NPC.
select is((select array_agg(character_id) from public.event_participants), array['f7000000-0000-4000-8000-000000000001'::uuid],
  'jogador vê o PC e não o NPC oculto entre os participantes');
select throws_ok($$ insert into public.event_participants (event_id, character_id, campaign_id)
  select e.id, 'f7000000-0000-4000-8000-000000000001', e.campaign_id from public.session_events e $$,
  '42501', null, 'jogador não liga participante');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000001');
insert into public.event_participants (event_id, character_id, campaign_id)
  select id, 'f7000000-0000-4000-8000-000000000001', campaign_id from public.session_events where description = 'Segredo do vilão';
select pg_temp.login_as('f0000000-0000-4000-8000-000000000002');
select is((select count(*)::int from public.event_participants where character_id = 'f7000000-0000-4000-8000-000000000001'), 1,
  'jogador não vê os participantes de um evento que ele não vê');
delete from public.event_participants;
reset role;
select is((select count(*)::int from public.event_participants), 3, 'jogador não desliga participante');

-- Resumos
select pg_temp.login_as('f0000000-0000-4000-8000-000000000001');
select lives_ok($$ insert into public.session_summaries (session_id, campaign_id, content)
  values ('f5000000-0000-4000-8000-0000000000a1', 'fa000000-0000-4000-8000-00000000000a', 'Resumo da sessão 1') $$,
  'mestre grava o resumo, que nasce proposto');
select throws_ok($$ insert into public.session_summaries (session_id, campaign_id, content, status)
  values ('f5000000-0000-4000-8000-0000000000a2', 'fa000000-0000-4000-8000-00000000000a', 'Já aprovado', 'approved') $$,
  '42501', null, 'nem o mestre grava um resumo já aprovado');
select throws_ok($$ insert into public.session_summaries (session_id, campaign_id, content)
  values ('f5000000-0000-4000-8000-0000000000a1', 'fa000000-0000-4000-8000-00000000000a', 'Outro resumo') $$,
  '23505', null, 'um resumo por sessão');
select throws_ok($$ insert into public.session_summaries (session_id, campaign_id, content)
  values ('f5000000-0000-4000-8000-0000000000b1', 'fa000000-0000-4000-8000-00000000000a', 'Sessão da B') $$,
  '23503', null, 'a sessão do resumo é da mesma campanha (ADR-42)');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000002');
select throws_ok($$ insert into public.session_summaries (session_id, campaign_id, content)
  values ('f5000000-0000-4000-8000-0000000000a2', 'fa000000-0000-4000-8000-00000000000a', 'Do jogador') $$,
  '42501', null, 'jogador não grava resumo');
select is((select count(*)::int from public.session_summaries), 0, 'jogador não vê o resumo proposto');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000001');
update public.session_summaries set status = 'approved' where session_id = 'f5000000-0000-4000-8000-0000000000a1';
select pg_temp.login_as('f0000000-0000-4000-8000-000000000002');
select is((select content from public.session_summaries), 'Resumo da sessão 1', 'jogador vê o resumo aprovado');
update public.session_summaries set content = 'Mudado pelo jogador';
reset role;
select is((select content from public.session_summaries), 'Resumo da sessão 1', 'jogador não altera o resumo');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000004');
select is((select count(*)::int from public.session_summaries), 0, 'mestre de outra campanha não vê o resumo');

-- O que pertence à sessão some com ela; o evento sobrevive à anotação de origem
reset role;
delete from public.campaign_documents where id = 'f6000000-0000-4000-8000-0000000000a1';
select is((select count(*)::int from public.session_events where description = 'Luta na ponte' and source_document_id is null), 1,
  'apagar a anotação de origem não apaga o evento, só tira a origem');
delete from public.sessions where id = 'f5000000-0000-4000-8000-0000000000a1';
select is((select count(*)::int from public.session_events) + (select count(*)::int from public.event_participants)
  + (select count(*)::int from public.session_summaries), 0,
  'apagar a sessão apaga os eventos, os participantes e o resumo dela');

select * from finish();
rollback;
