-- Decisões do mestre (ADR-35): todos os membros leem; só o mestre cadastra, em nome próprio, e
-- apaga; ninguém edita. A entrada ligada é do sistema de regras da campanha, e a sessão também.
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
--   gm_a  mestre da campanha A (Naruto) e da campanha C (outro sistema)
--   p1    jogador da campanha A
--   gm_b  mestre da campanha B (Naruto), sem nada na A
insert into auth.users (id, email) values
  ('f0000000-0000-4000-8000-000000000001', 'gm_a@test.local'),
  ('f0000000-0000-4000-8000-000000000002', 'p1@test.local'),
  ('f0000000-0000-4000-8000-000000000004', 'gm_b@test.local');

insert into public.rulesets (id, name, language) values
  ('ee000000-0000-4000-8000-0000000000ee', 'Sistema de Teste', 'simple');

insert into public.campaigns (id, ruleset_id, name)
select v.id, r.id, v.name
from public.rulesets r,
     (values ('fa000000-0000-4000-8000-00000000000a'::uuid, 'Fixture A'),
             ('fb000000-0000-4000-8000-00000000000b'::uuid, 'Fixture B')) v (id, name)
where r.name = 'Naruto Shinobi no Sho';
insert into public.campaigns (id, ruleset_id, name) values
  ('fc000000-0000-4000-8000-00000000000c', 'ee000000-0000-4000-8000-0000000000ee', 'Fixture C');

insert into public.campaign_members (campaign_id, user_id, role) values
  ('fa000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000001', 'gm'),
  ('fa000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000002', 'player'),
  ('fc000000-0000-4000-8000-00000000000c', 'f0000000-0000-4000-8000-000000000001', 'gm'),
  ('fb000000-0000-4000-8000-00000000000b', 'f0000000-0000-4000-8000-000000000004', 'gm');

insert into public.sessions (id, campaign_id, number) values
  ('f5000000-0000-4000-8000-0000000000a1', 'fa000000-0000-4000-8000-00000000000a', 1),
  ('f5000000-0000-4000-8000-0000000000b1', 'fb000000-0000-4000-8000-00000000000b', 1);

insert into public.rule_entries (id, ruleset_id, kind, name, source_path, source, body, language)
select 'ec000000-0000-4000-8000-000000000001', r.id, 'power', 'Raiton', 'Teste > Raiton', 'Livro Básico, p. 1', 'Poder de teste.', r.language
from public.rulesets r where r.name = 'Naruto Shinobi no Sho';
insert into public.rule_entries (id, ruleset_id, kind, name, source_path, source, body, language) values
  ('ec000000-0000-4000-8000-0000000000ee', 'ee000000-0000-4000-8000-0000000000ee', 'rule', 'Regra X', 'Regras > X', 'Livro X, p. 1', 'Texto de teste.', 'simple');

-- O sistema de regras da campanha A, para os inserts.
create temp table naruto as select id from public.rulesets where name = 'Naruto Shinobi no Sho';
grant select on naruto to authenticated;

select plan(17);

-- O mestre cadastra
select pg_temp.login_as('f0000000-0000-4000-8000-000000000001');
select lives_ok($$ insert into public.campaign_rulings (campaign_id, ruleset_id, entry_id, session_id, question, ruling)
  select 'fa000000-0000-4000-8000-00000000000a', id, 'ec000000-0000-4000-8000-000000000001', 'f5000000-0000-4000-8000-0000000000a1',
         'Raiton atravessa armadura?', 'Sim, ignora 2 de armadura.' from naruto $$,
  'o mestre cadastra uma decisão ligada a uma entrada e a uma sessão');
select is((select created_by from public.campaign_rulings where question = 'Raiton atravessa armadura?'),
  'f0000000-0000-4000-8000-000000000001'::uuid, 'quem cadastrou vem do banco');
select lives_ok($$ insert into public.campaign_rulings (campaign_id, ruleset_id, question, ruling)
  select 'fa000000-0000-4000-8000-00000000000a', id, 'Pode correr na água?', 'Só com controle de chakra.' from naruto $$,
  'a entrada e a sessão são opcionais');
select throws_ok($$ insert into public.campaign_rulings (campaign_id, ruleset_id, entry_id, question, ruling)
  select 'fa000000-0000-4000-8000-00000000000a', id, 'ec000000-0000-4000-8000-0000000000ee', 'Outro sistema', 'Não pode.' from naruto $$,
  '23503', null, 'a entrada precisa ser do sistema de regras da campanha');
select throws_ok($$ insert into public.campaign_rulings (campaign_id, ruleset_id, entry_id, question, ruling)
  values ('fa000000-0000-4000-8000-00000000000a', 'ee000000-0000-4000-8000-0000000000ee', 'ec000000-0000-4000-8000-0000000000ee', 'Sistema trocado', 'Não pode.') $$,
  '23503', null, 'o sistema de regras informado precisa ser o da campanha');
select throws_ok($$ insert into public.campaign_rulings (campaign_id, ruleset_id, session_id, question, ruling)
  select 'fa000000-0000-4000-8000-00000000000a', id, 'f5000000-0000-4000-8000-0000000000b1', 'Sessão da B', 'Não pode.' from naruto $$,
  '23503', null, 'a sessão precisa ser da campanha (ADR-42)');
select throws_ok($$ insert into public.campaign_rulings (campaign_id, ruleset_id, question, ruling, created_by)
  select 'fa000000-0000-4000-8000-00000000000a', id, 'Em nome de outro', 'Não pode.', 'f0000000-0000-4000-8000-000000000002' from naruto $$,
  '42501', null, 'o mestre não cadastra em nome de outra pessoa');
select throws_ok($$ insert into public.campaign_rulings (campaign_id, ruleset_id, question, ruling)
  select 'fa000000-0000-4000-8000-00000000000a', id, '  ', 'Sem pergunta.' from naruto $$,
  '23514', null, 'pergunta em branco é recusada');
select throws_ok($$ insert into public.campaign_rulings (campaign_id, ruleset_id, question, ruling)
  select 'fa000000-0000-4000-8000-00000000000a', id, 'Longa demais', repeat('a', 4001) from naruto $$,
  '23514', null, 'decisão acima de 4000 caracteres é recusada');
select throws_ok($$ update public.campaign_rulings set ruling = 'Mudou' $$,
  '42501', null, 'nem o mestre edita uma decisão');

-- Quem não é mestre da campanha
select pg_temp.login_as('f0000000-0000-4000-8000-000000000002');
select is((select count(*)::int from public.campaign_rulings), 2, 'o jogador lê as decisões da campanha');
select throws_ok($$ insert into public.campaign_rulings (campaign_id, ruleset_id, question, ruling)
  select 'fa000000-0000-4000-8000-00000000000a', id, 'Do jogador', 'Não pode.' from naruto $$,
  '42501', null, 'o jogador não cadastra decisão');
delete from public.campaign_rulings;
select pg_temp.login_as('f0000000-0000-4000-8000-000000000004');
select is((select count(*)::int from public.campaign_rulings), 0, 'o mestre de outra campanha não lê as decisões');
delete from public.campaign_rulings;
reset role;
select is((select count(*)::int from public.campaign_rulings), 2, 'nem o jogador nem o mestre de outra campanha apagam');

-- O mestre apaga; a sessão e a entrada saem sem apagar a decisão
select pg_temp.login_as('f0000000-0000-4000-8000-000000000001');
delete from public.campaign_rulings where question = 'Pode correr na água?';
reset role;
select is((select count(*)::int from public.campaign_rulings), 1, 'o mestre apaga uma decisão');
delete from public.sessions where id = 'f5000000-0000-4000-8000-0000000000a1';
delete from public.rule_entries where id = 'ec000000-0000-4000-8000-000000000001';
select is((select (session_id is null and entry_id is null)::text from public.campaign_rulings), 'true',
  'apagar a sessão ou a entrada não apaga a decisão, só tira a ligação');
delete from public.campaigns where id = 'fa000000-0000-4000-8000-00000000000a';
select is((select count(*)::int from public.campaign_rulings), 0, 'apagar a campanha apaga as decisões');

select * from finish();
rollback;
