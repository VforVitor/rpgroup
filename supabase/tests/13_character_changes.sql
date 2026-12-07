-- Mudanças de ficha aplicadas pelo jogador, com histórico garantido no banco (ADR-54).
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

create function pg_temp.login_anon() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  execute 'set local role anon';
end;
$$;

-- Fixtures, criadas como postgres. Tudo é desfeito pelo rollback no fim do arquivo.
--   gm_a      mestre da campanha A
--   player_a  jogador da A, dono do PC "PC do A"
--   player_b  jogador da A, dono do PC "PC do B"
--   gm_x      mestre da campanha X, do mesmo sistema, sem nada na A
insert into auth.users (id, email) values
  ('f0000000-0000-4000-8000-000000000001', 'gm_a@test.local'),
  ('f0000000-0000-4000-8000-000000000002', 'player_a@test.local'),
  ('f0000000-0000-4000-8000-000000000003', 'player_b@test.local'),
  ('f0000000-0000-4000-8000-000000000004', 'gm_x@test.local');

insert into public.rulesets (id, name, language) values ('ff000000-0000-4000-8000-0000000000ff', 'Outro Sistema', 'simple');

insert into public.campaigns (id, ruleset_id, name)
select v.id, r.id, v.name
from public.rulesets r,
     (values ('fa000000-0000-4000-8000-00000000000a'::uuid, 'Fixture A'),
             ('fb000000-0000-4000-8000-00000000000b'::uuid, 'Fixture X')) v (id, name)
where r.name = 'Naruto Shinobi no Sho';

insert into public.campaign_members (campaign_id, user_id, role) values
  ('fa000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000001', 'gm'),
  ('fa000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000002', 'player'),
  ('fa000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000003', 'player'),
  ('fb000000-0000-4000-8000-00000000000b', 'f0000000-0000-4000-8000-000000000004', 'gm');

insert into public.sessions (id, campaign_id, number) values
  ('5a000000-0000-4000-8000-000000000001', 'fa000000-0000-4000-8000-00000000000a', 1),
  ('5b000000-0000-4000-8000-000000000001', 'fb000000-0000-4000-8000-00000000000b', 1);

insert into public.rule_entries (id, ruleset_id, kind, name, source_path, source, body, language)
select v.id, r.id, 'effect', v.name, v.path, 'Livro Básico, p. 1', 'Efeito de teste.', r.language
from public.rulesets r
cross join (values
  ('ec000000-0000-4000-8000-000000000001'::uuid, 'Canhão Fixture', 'Fixture > Canhão'),
  ('ec000000-0000-4000-8000-000000000002'::uuid, 'Raio Fixture', 'Fixture > Raio')
) as v (id, name, path)
where r.name = 'Naruto Shinobi no Sho';
insert into public.rule_entries (id, ruleset_id, kind, name, source_path, source, body, language) values
  ('ee000000-0000-4000-8000-0000000000ee', 'ff000000-0000-4000-8000-0000000000ff', 'effect', 'De Fora', 'X > De Fora',
   'Livro X, p. 1', 'Outro sistema.', 'simple');

insert into public.characters (id, campaign_id, kind, owner_user_id, name, visibility, sheet) values
  ('d0000000-0000-4000-8000-0000000000a1', 'fa000000-0000-4000-8000-00000000000a', 'pc',
   'f0000000-0000-4000-8000-000000000002', 'PC do A', 'public', '{"campaignLevel": 4}'),
  ('d0000000-0000-4000-8000-0000000000b1', 'fa000000-0000-4000-8000-00000000000a', 'pc',
   'f0000000-0000-4000-8000-000000000003', 'PC do B', 'public', '{"campaignLevel": 4}'),
  ('d0000000-0000-4000-8000-0000000000c1', 'fa000000-0000-4000-8000-00000000000a', 'npc',
   null, 'Vilão', 'gm_only', null);

insert into public.character_techniques (id, character_id, campaign_id, entry_id, custom_name, power_level) values
  ('d1000000-0000-4000-8000-0000000000a1', 'd0000000-0000-4000-8000-0000000000a1',
   'fa000000-0000-4000-8000-00000000000a', 'ec000000-0000-4000-8000-000000000001', 'Kaminari', 1),
  ('d1000000-0000-4000-8000-0000000000b1', 'd0000000-0000-4000-8000-0000000000b1',
   'fa000000-0000-4000-8000-00000000000a', 'ec000000-0000-4000-8000-000000000001', 'Golpe do B', 1);

-- Atalho: muda o PC do A com os argumentos dados.
create function pg_temp.change_a(p_reason text, p_sheet jsonb, p_add jsonb, p_remove uuid[], p_session uuid default null)
returns uuid language sql as $$
  select public.apply_character_change('d0000000-0000-4000-8000-0000000000a1', p_session, p_reason, p_sheet, p_add, p_remove);
$$;

create function pg_temp.sheet_of(p_id uuid) returns jsonb language sql as $$
  select sheet from public.characters where id = p_id;
$$;

select plan(28);

select is((select prosecdef from pg_proc where proname = 'apply_character_change'), true,
  'apply_character_change é security definer, como create_campaign (ADR-43)');

-- O jogador muda o próprio PC
select pg_temp.login_as('f0000000-0000-4000-8000-000000000002');
select isnt(
  pg_temp.change_a('  Pontos da sessão 1 ', '{"campaignLevel": 4, "x": 1}', null, null, '5a000000-0000-4000-8000-000000000001'),
  null, 'o jogador aplica uma mudança na ficha do próprio PC');
select is(pg_temp.sheet_of('d0000000-0000-4000-8000-0000000000a1'), '{"campaignLevel": 4, "x": 1}'::jsonb, 'a ficha mudou');
select results_eq(
  $$ select changed_by, session_id, reason, change->'sheetBefore', change->'sheetAfter' from public.character_changes $$,
  $$ values ('f0000000-0000-4000-8000-000000000002'::uuid, '5a000000-0000-4000-8000-000000000001'::uuid, 'Pontos da sessão 1',
             '{"campaignLevel": 4}'::jsonb, '{"campaignLevel": 4, "x": 1}'::jsonb) $$,
  'o histórico guarda quem, a sessão, o motivo sem espaços nas pontas, e a ficha antes e depois');

select isnt(
  pg_temp.change_a('Trocou Kaminari por Raio',
    null,
    '[{"entryId": "ec000000-0000-4000-8000-000000000002", "customName": " Raijin ", "powerLevel": 2}]',
    array['d1000000-0000-4000-8000-0000000000a1'::uuid]),
  null, 'o jogador troca uma técnica do próprio PC');
select results_eq(
  $$ select custom_name, power_level from public.character_techniques where character_id = 'd0000000-0000-4000-8000-0000000000a1' $$,
  $$ values ('Raijin'::text, 2) $$,
  'a técnica antiga saiu e a nova entrou');
select is(
  (select change - 'sheetBefore' - 'sheetAfter' from public.character_changes where reason = 'Trocou Kaminari por Raio'),
  '{"techniquesAdded": [{"entryId": "ec000000-0000-4000-8000-000000000002", "customName": "Raijin", "powerLevel": 2}],
    "techniquesRemoved": [{"entryId": "ec000000-0000-4000-8000-000000000001", "customName": "Kaminari", "powerLevel": 1}]}'::jsonb,
  'o histórico guarda as técnicas que entraram e as que saíram');

-- Tudo ou nada
select throws_ok(
  $$ select pg_temp.change_a('Rouba técnica', '{"campaignLevel": 5}',
       '[{"entryId": "ec000000-0000-4000-8000-000000000001"}]', array['d1000000-0000-4000-8000-0000000000b1'::uuid]) $$,
  '22023', 'técnica não é do personagem', 'não tira técnica de outro personagem');
select throws_ok(
  $$ select pg_temp.change_a('De fora', '{"campaignLevel": 5}', '[{"entryId": "ee000000-0000-4000-8000-0000000000ee"}]', null) $$,
  '22023', 'técnica fora do sistema da campanha', 'não aceita técnica de outro sistema');
select throws_ok(
  $$ select pg_temp.change_a('Sessão de outra campanha', '{"campaignLevel": 5}', null, null, '5b000000-0000-4000-8000-000000000001') $$,
  '23503', null, 'não liga a mudança a uma sessão de outra campanha (ADR-42)');
select is(pg_temp.sheet_of('d0000000-0000-4000-8000-0000000000a1'), '{"campaignLevel": 4, "x": 1}'::jsonb,
  'nenhuma das mudanças recusadas mexeu na ficha');
select is((select count(*)::int from public.character_techniques where character_id = 'd0000000-0000-4000-8000-0000000000a1'), 1,
  'nem nas técnicas');
select throws_ok($$ select pg_temp.change_a('   ', '{"campaignLevel": 5}', null, null) $$, '22023', 'motivo inválido', 'o motivo é obrigatório');
select throws_ok($$ select pg_temp.change_a('Nada', null, '[]', '{}') $$, '22023', 'nenhuma mudança', 'uma mudança precisa mudar algo');

-- Quem pode
select throws_ok(
  $$ select public.apply_character_change('d0000000-0000-4000-8000-0000000000b1', null, 'Mexe no do B', '{}', null, null) $$,
  '42501', 'personagem não encontrado', 'o jogador não muda o PC de outro jogador');
select throws_ok(
  $$ select public.apply_character_change('d0000000-0000-4000-8000-0000000000c1', null, 'Mexe no vilão', '{}', null, null) $$,
  '42501', 'personagem não encontrado', 'o jogador não muda NPC, e recebe o mesmo erro de um personagem que não existe');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000001');
select isnt(public.apply_character_change('d0000000-0000-4000-8000-0000000000b1', null, 'Correção do mestre', '{"campaignLevel": 5}', null, null),
  null, 'o mestre muda o PC de um jogador');
select isnt(public.apply_character_change('d0000000-0000-4000-8000-0000000000c1', null, 'Vilão subiu', '{"campaignLevel": 8}', null, null),
  null, 'o mestre muda um NPC');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000004');
select throws_ok(
  $$ select public.apply_character_change('d0000000-0000-4000-8000-0000000000a1', null, 'Intruso', '{}', null, null) $$,
  '42501', 'personagem não encontrado', 'o mestre de outra campanha não muda');

-- Nenhum caminho por fora da função
select pg_temp.login_as('f0000000-0000-4000-8000-000000000002');
select throws_ok($$ update public.characters set sheet = '{}' where id = 'd0000000-0000-4000-8000-0000000000a1' $$,
  '42501', null, 'o dono não muda a ficha direto, sem histórico');
select throws_ok($$ delete from public.character_techniques where character_id = 'd0000000-0000-4000-8000-0000000000a1' $$,
  '42501', null, 'nem tira técnica direto');
select throws_ok(
  $$ insert into public.character_changes (character_id, campaign_id, changed_by, reason, change)
     values ('d0000000-0000-4000-8000-0000000000a1', 'fa000000-0000-4000-8000-00000000000a',
             'f0000000-0000-4000-8000-000000000002', 'Falso', '{}') $$,
  '42501', null, 'nem escreve no histórico direto');

-- Quem lê o histórico
select pg_temp.login_as('f0000000-0000-4000-8000-000000000003');
select is((select count(*)::int from public.character_changes where character_id = 'd0000000-0000-4000-8000-0000000000a1'), 2,
  'outro jogador da campanha lê o histórico de um PC público');
select is((select count(*)::int from public.character_changes where character_id = 'd0000000-0000-4000-8000-0000000000c1'), 0,
  'mas não o do NPC oculto');
select pg_temp.login_as('f0000000-0000-4000-8000-000000000004');
select is((select count(*)::int from public.character_changes), 0, 'quem não é da campanha não lê nada');

-- Apagar a sessão não apaga o histórico
reset role;
delete from public.sessions where id = '5a000000-0000-4000-8000-000000000001';
select is((select session_id from public.character_changes where reason = 'Pontos da sessão 1'), null,
  'apagar a sessão só tira a sessão da linha do histórico');

-- Quem saiu da campanha não muda mais o PC que ficou lá.
delete from public.campaign_members
where campaign_id = 'fa000000-0000-4000-8000-00000000000a' and user_id = 'f0000000-0000-4000-8000-000000000003';
select pg_temp.login_as('f0000000-0000-4000-8000-000000000003');
select throws_ok(
  $$ select public.apply_character_change('d0000000-0000-4000-8000-0000000000b1', null, 'Depois de sair', '{}', null, null) $$,
  '42501', 'personagem não encontrado', 'o dono que saiu da campanha não muda mais o próprio PC');

select pg_temp.login_anon();
select throws_ok(
  $$ select public.apply_character_change('d0000000-0000-4000-8000-0000000000a1', null, 'Anon', '{}', null, null) $$,
  '42501', null, 'anon não muda nada');

select * from finish();
rollback;
