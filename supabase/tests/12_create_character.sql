-- Salvar personagem e técnicas numa transação, pela função create_character (ADR-51).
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
--   gm_a      mestre da campanha A (Shinobi no Sho)
--   player_a  jogador da campanha A
--   outsider  sem campanha
insert into auth.users (id, email) values
  ('f0000000-0000-4000-8000-000000000001', 'gm_a@test.local'),
  ('f0000000-0000-4000-8000-000000000002', 'player_a@test.local'),
  ('f0000000-0000-4000-8000-000000000003', 'outsider@test.local');

insert into public.rulesets (id, name, language) values ('ff000000-0000-4000-8000-0000000000ff', 'Outro Sistema', 'simple');

insert into public.campaigns (id, ruleset_id, name)
select 'fa000000-0000-4000-8000-00000000000a', r.id, 'Fixture A'
from public.rulesets r where r.name = 'Naruto Shinobi no Sho';

-- O jogador também joga uma campanha de outro sistema: a entrada dele fica visível, e só a
-- conferência do sistema da campanha impede a técnica de outro sistema.
insert into public.campaigns (id, ruleset_id, name) values
  ('fb000000-0000-4000-8000-00000000000b', 'ff000000-0000-4000-8000-0000000000ff', 'Fixture X');

insert into public.campaign_members (campaign_id, user_id, role) values
  ('fa000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000001', 'gm'),
  ('fa000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000002', 'player'),
  ('fb000000-0000-4000-8000-00000000000b', 'f0000000-0000-4000-8000-000000000002', 'player');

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

-- Atalho: o jogador salva um PC dele com as técnicas dadas.
create function pg_temp.save_pc(p_name text, p_techniques jsonb) returns uuid language sql as $$
  select public.create_character('fa000000-0000-4000-8000-00000000000a', 'pc', 'f0000000-0000-4000-8000-000000000002',
    p_name, 'public', '{"campaignLevel": 4}'::jsonb, p_techniques);
$$;

create function pg_temp.count_named(p_name text) returns int language sql as $$
  select count(*)::int from public.characters where name = p_name;
$$;

select plan(17);

select is((select prosecdef from pg_proc where proname = 'create_character'), false,
  'create_character é security invoker: o RLS decide quem salva');

-- O jogador salva o próprio PC, com técnicas
select pg_temp.login_as('f0000000-0000-4000-8000-000000000002');
select isnt(pg_temp.save_pc('Hikaru Fixture', '[
  {"entryId": "ec000000-0000-4000-8000-000000000001", "customName": "Kaminari", "powerLevel": 2},
  {"entryId": "ec000000-0000-4000-8000-000000000002", "customName": "  ", "powerLevel": 2, "notes": "via Versatilidade"}
]'), null, 'o jogador salva o próprio PC com as técnicas');
select results_eq(
  $$ select t.custom_name, t.power_level, t.notes from public.character_techniques t
     join public.characters c on c.id = t.character_id where c.name = 'Hikaru Fixture' order by t.entry_id $$,
  $$ values ('Kaminari'::text, 2, null::text), (null, 2, 'via Versatilidade') $$,
  'as técnicas ficam ligadas ao personagem; nome personalizado em branco fica vazio');
select is((select sheet->>'campaignLevel' from public.characters where name = 'Hikaru Fixture'), '4', 'a ficha é guardada');
select isnt(pg_temp.save_pc('Sem Técnicas', null), null, 'técnicas podem faltar');

-- Tudo ou nada
select is((select count(*)::int from public.rule_entries where id = 'ee000000-0000-4000-8000-0000000000ee'), 1,
  'o jogador vê a entrada do outro sistema, pela outra campanha');
select throws_ok($$ select pg_temp.save_pc('Fora do Sistema', '[{"entryId": "ee000000-0000-4000-8000-0000000000ee"}]') $$,
  '22023', 'técnica fora do sistema da campanha', 'técnica de outro sistema é recusada');
select is(pg_temp.count_named('Fora do Sistema'), 0, 'e o personagem também não fica');
select throws_ok($$ select pg_temp.save_pc('Entrada Inexistente', '[{"entryId": "ec000000-0000-4000-8000-0000000000ff"}]') $$,
  '22023', 'técnica fora do sistema da campanha', 'entrada que não existe é recusada');
select throws_ok($$ select pg_temp.save_pc('Nível Zero', '[{"entryId": "ec000000-0000-4000-8000-000000000001", "powerLevel": 0}]') $$,
  '23514', null, 'nível do poder inválido é recusado');
select is(pg_temp.count_named('Nível Zero'), 0, 'e o personagem também não fica');
select throws_ok($$ select pg_temp.save_pc('Lista Errada', '{"entryId": "ec000000-0000-4000-8000-000000000001"}') $$,
  '22023', 'técnicas inválidas', 'técnicas precisam vir numa lista');

-- O RLS continua decidindo
select throws_ok(
  $$ select public.create_character('fa000000-0000-4000-8000-00000000000a', 'pc', 'f0000000-0000-4000-8000-000000000001',
       'PC alheio', 'public', null, null) $$,
  '42501', null, 'o jogador não salva PC de outra pessoa');
select throws_ok(
  $$ select public.create_character('fa000000-0000-4000-8000-00000000000a', 'npc', null, 'NPC', 'gm_only', null, null) $$,
  '42501', null, 'o jogador não salva NPC');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000001');
select isnt(
  public.create_character('fa000000-0000-4000-8000-00000000000a', 'npc', null, 'Vilão Fixture', 'gm_only', null,
    '[{"entryId": "ec000000-0000-4000-8000-000000000001", "customName": "Sombra"}]'),
  null, 'o mestre salva um NPC oculto com técnica');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000003');
select throws_ok(
  $$ select public.create_character('fa000000-0000-4000-8000-00000000000a', 'pc', 'f0000000-0000-4000-8000-000000000003',
       'Intruso', 'public', null, null) $$,
  '42501', 'campanha não encontrada', 'quem não é da campanha não salva nela');

select pg_temp.login_anon();
select throws_ok(
  $$ select public.create_character('fa000000-0000-4000-8000-00000000000a', 'pc', null, 'Anon', 'public', null, null) $$,
  '42501', null, 'anon não salva');

select * from finish();
rollback;
