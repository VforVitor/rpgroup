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
select plan(10);

select is((select display_name from public.profiles where id = 'f0000000-0000-4000-8000-000000000001'), 'gm_a',
  'o cadastro cria o perfil, com o nome tirado do e-mail');

insert into auth.users (id, email, raw_user_meta_data)
values ('f0000000-0000-4000-8000-000000000009', 'x@test.local', '{"display_name": "Naruto"}');
select is((select display_name from public.profiles where id = 'f0000000-0000-4000-8000-000000000009'),
  'Naruto', 'o cadastro usa o display_name dos metadados quando existe');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.profiles where id = 'f0000000-0000-4000-8000-000000000001'), 1, 'lê o próprio perfil');
select is((select count(*)::int from public.profiles where id = 'f0000000-0000-4000-8000-000000000002'), 1,
  'lê o perfil de quem divide uma campanha');
select is((select count(*)::int from public.profiles where id = 'f0000000-0000-4000-8000-000000000003'), 0,
  'não lê o perfil de quem não divide nenhuma campanha');

select lives_ok($$ update public.profiles set display_name = 'Mestre' where id = 'f0000000-0000-4000-8000-000000000001' $$,
  'altera o próprio nome');
update public.profiles set display_name = 'Invasor' where id = 'f0000000-0000-4000-8000-000000000002';
select throws_ok($$ update public.profiles set id = gen_random_uuid() where id = 'f0000000-0000-4000-8000-000000000001' $$,
  '42501', null, 'não altera o próprio id');
select throws_ok($$ insert into public.profiles (id, display_name) values (gen_random_uuid(), 'x') $$,
  '42501', null, 'não cria perfil diretamente');

select pg_temp.login_anon();
select throws_ok('select * from public.profiles', '42501', null, 'anon não lê perfis');

reset role;
select results_eq(
  $$ select display_name from public.profiles where id in ('f0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000002') order by id $$,
  $$ values ('Mestre'), ('player_a') $$,
  'só o próprio nome mudou; o update no perfil alheio não teve efeito');

select * from finish();
rollback;
