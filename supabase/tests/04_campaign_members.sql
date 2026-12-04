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
--   player_a jogador da campanha A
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

insert into public.sessions (campaign_id, number) values
  ('fa000000-0000-4000-8000-00000000000a', 1),
  ('fb000000-0000-4000-8000-00000000000b', 1);
select plan(11);

select pg_temp.login_as('f0000000-0000-4000-8000-000000000002');
select is((select count(*)::int from public.campaign_members where campaign_id = 'fa000000-0000-4000-8000-00000000000a'), 2,
  'jogador vê todos os membros da própria campanha');
select is((select count(*)::int from public.campaign_members where campaign_id = 'fb000000-0000-4000-8000-00000000000b'), 0,
  'jogador não vê os membros de campanha alheia');
select throws_ok(
  $$ insert into public.campaign_members values ('fa000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000003', 'player') $$,
  '42501', null, 'jogador não adiciona membros');
update public.campaign_members set role = 'gm' where campaign_id = 'fa000000-0000-4000-8000-00000000000a' and user_id = 'f0000000-0000-4000-8000-000000000002';
reset role;
select is((select role::text from public.campaign_members where campaign_id = 'fa000000-0000-4000-8000-00000000000a' and user_id = 'f0000000-0000-4000-8000-000000000002'),
  'player', 'jogador não se promove a mestre');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000001');
select throws_ok(
  $$ insert into public.campaign_members values ('fb000000-0000-4000-8000-00000000000b', 'f0000000-0000-4000-8000-000000000001', 'gm') $$,
  '42501', null, 'mestre da A não se adiciona à B');
select lives_ok($$ insert into public.campaign_members values ('fa000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000003', 'player') $$,
  'mestre adiciona um jogador');
select throws_ok(
  $$ update public.campaign_members set user_id = 'f0000000-0000-4000-8000-000000000003' where campaign_id = 'fa000000-0000-4000-8000-00000000000a' and user_id = 'f0000000-0000-4000-8000-000000000002' $$,
  '42501', null, 'mestre não troca o usuário de um membro');

-- A campanha nunca fica sem mestre
select throws_ok(
  $$ update public.campaign_members set role = 'player' where campaign_id = 'fa000000-0000-4000-8000-00000000000a' and user_id = 'f0000000-0000-4000-8000-000000000001' $$,
  'P0001', 'a campanha precisa de pelo menos um mestre', 'o único mestre não vira jogador');
select throws_ok(
  $$ delete from public.campaign_members where campaign_id = 'fa000000-0000-4000-8000-00000000000a' and user_id = 'f0000000-0000-4000-8000-000000000001' $$,
  'P0001', 'a campanha precisa de pelo menos um mestre', 'o único mestre não sai da campanha');

select lives_ok($$ update public.campaign_members set role = 'gm' where campaign_id = 'fa000000-0000-4000-8000-00000000000a' and user_id = 'f0000000-0000-4000-8000-000000000002' $$,
  'mestre promove um jogador a mestre');
select lives_ok($$ delete from public.campaign_members where campaign_id = 'fa000000-0000-4000-8000-00000000000a' and user_id = 'f0000000-0000-4000-8000-000000000001' $$,
  'com outro mestre na campanha, o mestre pode sair');

select * from finish();
rollback;
