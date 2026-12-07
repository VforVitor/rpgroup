begin;
create extension if not exists pgtap with schema extensions;

-- Entra como um usuário de teste: papel authenticated com o JWT dele, como o Supabase faz.
create function pg_temp.login_as(p_user_id uuid) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user_id, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

create function pg_temp.login_anon() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  execute 'set local role anon';
end;
$$;

-- Fixtures, criadas como postgres. Tudo é desfeito pelo rollback no fim do arquivo.
--   gm_a     mestre da campanha A
--   player_a jogador da campanha A, dono do PC "Kenji Teste"
--   gm_b     mestre da campanha B, sem nada na A
insert into auth.users (id, email) values
  ('f0000000-0000-4000-8000-000000000001', 'gm_a@test.local'),
  ('f0000000-0000-4000-8000-000000000002', 'player_a@test.local'),
  ('f0000000-0000-4000-8000-000000000003', 'gm_b@test.local');

insert into public.campaigns (id, ruleset_id, name)
select v.id, r.id, v.name
from public.rulesets r,
     (values ('fa000000-0000-4000-8000-00000000000a'::uuid, 'Fixture A'),
             ('fb000000-0000-4000-8000-00000000000b'::uuid, 'Fixture B')) v (id, name)
where r.name = 'Naruto Shinobi no Sho';

insert into public.campaign_members (campaign_id, user_id, role) values
  ('fa000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000001', 'gm'),
  ('fa000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000002', 'player'),
  ('fb000000-0000-4000-8000-00000000000b', 'f0000000-0000-4000-8000-000000000003', 'gm');

insert into public.rule_entries (id, ruleset_id, kind, name, source_path, source, body, language)
select 'ec000000-0000-4000-8000-000000000001', r.id, 'effect', 'Canhão de Teste',
       'Poderes > Teste > Canhão de Teste', 'Livro Básico, p. 1', 'Efeito de teste.', r.language
from public.rulesets r where r.name = 'Naruto Shinobi no Sho';

insert into public.characters (id, campaign_id, kind, owner_user_id, name, visibility) values
  ('d0000000-0000-4000-8000-0000000000a1', 'fa000000-0000-4000-8000-00000000000a', 'pc',
   'f0000000-0000-4000-8000-000000000002', 'Kenji Teste', 'public'),
  ('d0000000-0000-4000-8000-0000000000a2', 'fa000000-0000-4000-8000-00000000000a', 'npc',
   null, 'Vilão Secreto', 'gm_only'),
  ('d0000000-0000-4000-8000-0000000000b1', 'fb000000-0000-4000-8000-00000000000b', 'npc',
   null, 'NPC da B', 'public');

insert into public.character_techniques (id, character_id, campaign_id, entry_id, custom_name, power_level) values
  ('d1000000-0000-4000-8000-0000000000a1', 'd0000000-0000-4000-8000-0000000000a1',
   'fa000000-0000-4000-8000-00000000000a', 'ec000000-0000-4000-8000-000000000001', 'Kaminari Teste', 1),
  ('d1000000-0000-4000-8000-0000000000a2', 'd0000000-0000-4000-8000-0000000000a2',
   'fa000000-0000-4000-8000-00000000000a', 'ec000000-0000-4000-8000-000000000001', 'Sombra Secreta', 2),
  ('d1000000-0000-4000-8000-0000000000b1', 'd0000000-0000-4000-8000-0000000000b1',
   'fb000000-0000-4000-8000-00000000000b', 'ec000000-0000-4000-8000-000000000001', 'Técnica da B', 1);

select plan(24);

-- Leitura (docs/arquitetura.md, 4). As contagens olham só as campanhas das fixtures.
select pg_temp.login_as('f0000000-0000-4000-8000-000000000001');
select results_eq(
  $$ select name from public.characters where campaign_id = 'fa000000-0000-4000-8000-00000000000a' order by name $$,
  $$ values ('Kenji Teste'), ('Vilão Secreto') $$,
  'o mestre lê todos os personagens da campanha, inclusive os NPCs ocultos');
select results_eq(
  $$ select custom_name from public.character_techniques order by custom_name $$,
  $$ values ('Kaminari Teste'), ('Sombra Secreta') $$,
  'o mestre lê todas as técnicas da campanha, e nenhuma de outra');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000002');
select results_eq(
  $$ select name from public.characters $$,
  $$ values ('Kenji Teste') $$,
  'o jogador lê os personagens públicos, não o NPC oculto nem os de outra campanha');
select results_eq(
  $$ select custom_name from public.character_techniques $$,
  $$ values ('Kaminari Teste') $$,
  'o jogador não lê as técnicas do NPC oculto');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000003');
select is((select count(*)::int from public.characters where campaign_id = 'fa000000-0000-4000-8000-00000000000a'), 0,
  'quem não é da campanha A não lê os personagens dela');
select is((select count(*)::int from public.character_techniques where campaign_id = 'fa000000-0000-4000-8000-00000000000a'), 0,
  'quem não é da campanha A não lê as técnicas dela');

select pg_temp.login_anon();
select throws_ok('select * from public.characters', '42501', null, 'anon não lê personagens');
select throws_ok('select * from public.character_techniques', '42501', null, 'anon não lê técnicas');

-- Escrita na Fase 2: o mestre cria e apaga personagens e cria técnicas; ninguém edita.
select pg_temp.login_as('f0000000-0000-4000-8000-000000000001');
select lives_ok(
  $$ insert into public.characters (id, campaign_id, kind, name)
     values ('d0000000-0000-4000-8000-0000000000a3', 'fa000000-0000-4000-8000-00000000000a', 'npc', 'Novo NPC') $$,
  'o mestre cria um personagem');
select lives_ok(
  $$ insert into public.character_techniques (character_id, campaign_id, entry_id, custom_name)
     values ('d0000000-0000-4000-8000-0000000000a3', 'fa000000-0000-4000-8000-00000000000a',
             'ec000000-0000-4000-8000-000000000001', 'Golpe Novo') $$,
  'o mestre cria uma técnica');
select throws_ok(
  $$ update public.characters set name = 'Outro' where id = 'd0000000-0000-4000-8000-0000000000a1' $$,
  '42501', null, 'nem o mestre edita um personagem na Fase 2');
select throws_ok(
  $$ update public.character_techniques set custom_name = 'Outro' where id = 'd1000000-0000-4000-8000-0000000000a1' $$,
  '42501', null, 'nem o mestre edita uma técnica');
select throws_ok(
  $$ delete from public.character_techniques where id = 'd1000000-0000-4000-8000-0000000000a1' $$,
  '42501', null, 'nem o mestre apaga uma técnica sozinha');
select throws_ok(
  $$ insert into public.characters (campaign_id, kind, name)
     values ('fb000000-0000-4000-8000-00000000000b', 'npc', 'Intruso') $$,
  '42501', null, 'o mestre da A não cria personagem na B');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000002');
select throws_ok(
  $$ insert into public.characters (campaign_id, kind, name)
     values ('fa000000-0000-4000-8000-00000000000a', 'pc', 'Jogador Criando') $$,
  '42501', null, 'o jogador não cria PC sem ser o dono dele (ADR-49)');
select throws_ok(
  $$ insert into public.character_techniques (character_id, campaign_id, entry_id, custom_name)
     values ('d0000000-0000-4000-8000-0000000000a2', 'fa000000-0000-4000-8000-00000000000a',
             'ec000000-0000-4000-8000-000000000001', 'Técnica Alheia') $$,
  '42501', null, 'o jogador não cria técnica num personagem que não é dele');
delete from public.characters where id = 'd0000000-0000-4000-8000-0000000000a2';
reset role;
select is((select count(*)::int from public.characters where id = 'd0000000-0000-4000-8000-0000000000a2'), 1,
  'o jogador não apaga um personagem que não é dele');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000001');
select lives_ok($$ delete from public.characters where id = 'd0000000-0000-4000-8000-0000000000a2' $$,
  'o mestre apaga um personagem');
reset role;
select is((select count(*)::int from public.character_techniques where character_id = 'd0000000-0000-4000-8000-0000000000a2'), 0,
  'as técnicas saem junto com o personagem apagado');

-- Consistência no banco, como postgres (ignora o RLS de propósito).
select throws_ok(
  $$ insert into public.character_techniques (character_id, campaign_id, entry_id)
     values ('d0000000-0000-4000-8000-0000000000a1', 'fb000000-0000-4000-8000-00000000000b',
             'ec000000-0000-4000-8000-000000000001') $$,
  '23503', null, 'a técnica não fica numa campanha diferente da do personagem (ADR-42)');
select throws_ok(
  $$ insert into public.characters (campaign_id, kind, owner_user_id, name)
     values ('fa000000-0000-4000-8000-00000000000a', 'npc', 'f0000000-0000-4000-8000-000000000002', 'NPC com dono') $$,
  '23514', null, 'NPC não tem dono');
select throws_ok(
  $$ insert into public.characters (campaign_id, kind, name, visibility)
     values ('fa000000-0000-4000-8000-00000000000a', 'pc', 'PC oculto', 'gm_only') $$,
  '23514', null, 'só NPC fica oculto');
select throws_ok(
  $$ insert into public.characters (campaign_id, kind, name)
     values ('fa000000-0000-4000-8000-00000000000a', 'npc', '   ') $$,
  '23514', null, 'o nome do personagem não fica vazio');
select throws_ok(
  $$ insert into public.character_techniques (character_id, campaign_id, entry_id, power_level)
     values ('d0000000-0000-4000-8000-0000000000a1', 'fa000000-0000-4000-8000-00000000000a',
             'ec000000-0000-4000-8000-000000000001', 0) $$,
  '23514', null, 'o nível do poder é positivo');

select * from finish();
rollback;
