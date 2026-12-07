-- O jogador cria e apaga o próprio PC e cria as técnicas dele (ADR-49).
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
--   gm_a      mestre da campanha A
--   player_a  jogador da campanha A
--   player_b  outro jogador da campanha A, dono do PC "PC do B"
--   outsider  jogador só da campanha B
insert into auth.users (id, email) values
  ('f0000000-0000-4000-8000-000000000001', 'gm_a@test.local'),
  ('f0000000-0000-4000-8000-000000000002', 'player_a@test.local'),
  ('f0000000-0000-4000-8000-000000000003', 'player_b@test.local'),
  ('f0000000-0000-4000-8000-000000000004', 'outsider@test.local');

insert into public.campaigns (id, ruleset_id, name)
select v.id, r.id, v.name
from public.rulesets r,
     (values ('fa000000-0000-4000-8000-00000000000a'::uuid, 'Fixture A'),
             ('fb000000-0000-4000-8000-00000000000b'::uuid, 'Fixture B')) v (id, name)
where r.name = 'Naruto Shinobi no Sho';

insert into public.campaign_members (campaign_id, user_id, role) values
  ('fa000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000001', 'gm'),
  ('fa000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000002', 'player'),
  ('fa000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000003', 'player'),
  ('fb000000-0000-4000-8000-00000000000b', 'f0000000-0000-4000-8000-000000000004', 'player');

insert into public.rule_entries (id, ruleset_id, kind, name, source_path, source, body, language)
select 'ec000000-0000-4000-8000-000000000001', r.id, 'effect', 'Canhão de Teste',
       'Poderes > Teste > Canhão de Teste', 'Livro Básico, p. 1', 'Efeito de teste.', r.language
from public.rulesets r where r.name = 'Naruto Shinobi no Sho';

insert into public.characters (id, campaign_id, kind, owner_user_id, name) values
  ('d0000000-0000-4000-8000-0000000000b1', 'fa000000-0000-4000-8000-00000000000a', 'pc',
   'f0000000-0000-4000-8000-000000000003', 'PC do B');

select plan(14);

-- Criar
select pg_temp.login_as('f0000000-0000-4000-8000-000000000002');
select lives_ok(
  $$ insert into public.characters (id, campaign_id, kind, owner_user_id, name)
     values ('d0000000-0000-4000-8000-0000000000a1', 'fa000000-0000-4000-8000-00000000000a', 'pc',
             'f0000000-0000-4000-8000-000000000002', 'PC do A') $$,
  'o jogador cria o próprio PC');
select throws_ok(
  $$ insert into public.characters (campaign_id, kind, owner_user_id, name)
     values ('fa000000-0000-4000-8000-00000000000a', 'pc', 'f0000000-0000-4000-8000-000000000003', 'PC alheio') $$,
  '42501', null, 'o jogador não cria um PC de outro jogador');
select throws_ok(
  $$ insert into public.characters (campaign_id, kind, name)
     values ('fa000000-0000-4000-8000-00000000000a', 'pc', 'PC sem dono') $$,
  '42501', null, 'o jogador não cria um PC sem dono');
select throws_ok(
  $$ insert into public.characters (campaign_id, kind, name)
     values ('fa000000-0000-4000-8000-00000000000a', 'npc', 'NPC do jogador') $$,
  '42501', null, 'o jogador não cria NPC');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000004');
select throws_ok(
  $$ insert into public.characters (campaign_id, kind, owner_user_id, name)
     values ('fa000000-0000-4000-8000-00000000000a', 'pc', 'f0000000-0000-4000-8000-000000000004', 'Intruso') $$,
  '42501', null, 'quem não é da campanha não cria PC nela, nem sendo o dono');

-- Técnicas
select pg_temp.login_as('f0000000-0000-4000-8000-000000000002');
select lives_ok(
  $$ insert into public.character_techniques (character_id, campaign_id, entry_id, custom_name, power_level)
     values ('d0000000-0000-4000-8000-0000000000a1', 'fa000000-0000-4000-8000-00000000000a',
             'ec000000-0000-4000-8000-000000000001', 'Golpe do A', 1) $$,
  'o jogador cria uma técnica no próprio PC');
select throws_ok(
  $$ insert into public.character_techniques (character_id, campaign_id, entry_id, custom_name)
     values ('d0000000-0000-4000-8000-0000000000b1', 'fa000000-0000-4000-8000-00000000000a',
             'ec000000-0000-4000-8000-000000000001', 'Golpe intruso') $$,
  '42501', null, 'o jogador não cria técnica no PC de outro jogador');

-- Ninguém edita, e técnica não sai sozinha (ADR-47)
select throws_ok(
  $$ update public.characters set name = 'Outro' where id = 'd0000000-0000-4000-8000-0000000000a1' $$,
  '42501', null, 'o jogador não edita o próprio PC');
select throws_ok(
  $$ delete from public.character_techniques where character_id = 'd0000000-0000-4000-8000-0000000000a1' $$,
  '42501', null, 'o jogador não apaga uma técnica sozinha');

-- Apagar
delete from public.characters where id = 'd0000000-0000-4000-8000-0000000000b1';
reset role;
select is((select count(*)::int from public.characters where id = 'd0000000-0000-4000-8000-0000000000b1'), 1,
  'o jogador não apaga o PC de outro jogador');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000002');
select lives_ok($$ delete from public.characters where id = 'd0000000-0000-4000-8000-0000000000a1' $$,
  'o jogador apaga o próprio PC');
reset role;
select is((select count(*)::int from public.character_techniques where character_id = 'd0000000-0000-4000-8000-0000000000a1'), 0,
  'as técnicas saem junto com o PC apagado');

-- O mestre continua podendo criar o PC de um jogador, que então cria as técnicas dele.
select pg_temp.login_as('f0000000-0000-4000-8000-000000000001');
select lives_ok(
  $$ insert into public.characters (id, campaign_id, kind, owner_user_id, name)
     values ('d0000000-0000-4000-8000-0000000000a2', 'fa000000-0000-4000-8000-00000000000a', 'pc',
             'f0000000-0000-4000-8000-000000000002', 'PC do A, pelo mestre') $$,
  'o mestre cria o PC de um jogador');
select pg_temp.login_as('f0000000-0000-4000-8000-000000000002');
select lives_ok(
  $$ insert into public.character_techniques (character_id, campaign_id, entry_id, custom_name)
     values ('d0000000-0000-4000-8000-0000000000a2', 'fa000000-0000-4000-8000-00000000000a',
             'ec000000-0000-4000-8000-000000000001', 'Golpe novo') $$,
  'o jogador cria técnicas no PC que o mestre criou para ele');

select * from finish();
rollback;
