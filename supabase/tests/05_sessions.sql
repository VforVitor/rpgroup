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
select plan(9);

select pg_temp.login_as('f0000000-0000-4000-8000-000000000002');
select is((select count(*)::int from public.sessions where campaign_id = 'fa000000-0000-4000-8000-00000000000a'), 1,
  'jogador lê as sessões da própria campanha');
select is((select count(*)::int from public.sessions where campaign_id = 'fb000000-0000-4000-8000-00000000000b'), 0,
  'jogador não lê sessões de campanha alheia');
select throws_ok($$ insert into public.sessions (campaign_id, number) values ('fa000000-0000-4000-8000-00000000000a', 2) $$,
  '42501', null, 'jogador não cria sessão');
update public.sessions set played_on = '2026-01-01' where campaign_id = 'fa000000-0000-4000-8000-00000000000a';
delete from public.sessions where campaign_id = 'fa000000-0000-4000-8000-00000000000a';
reset role;
select is((select count(*)::int from public.sessions where campaign_id = 'fa000000-0000-4000-8000-00000000000a' and played_on is null), 1,
  'jogador não altera nem apaga sessão');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000001');
select lives_ok($$ insert into public.sessions (campaign_id, number) values ('fa000000-0000-4000-8000-00000000000a', 2) $$, 'mestre cria sessão');
select throws_ok($$ insert into public.sessions (campaign_id, number) values ('fa000000-0000-4000-8000-00000000000a', 2) $$,
  '23505', null, 'o número da sessão é único na campanha');
select throws_ok($$ insert into public.sessions (campaign_id, number) values ('fb000000-0000-4000-8000-00000000000b', 9) $$,
  '42501', null, 'mestre da A não cria sessão na B');
select lives_ok($$ update public.sessions set played_on = '2026-12-01' where campaign_id = 'fa000000-0000-4000-8000-00000000000a' and number = 1 $$,
  'mestre altera a data da sessão');
select throws_ok($$ update public.sessions set campaign_id = 'fb000000-0000-4000-8000-00000000000b' where campaign_id = 'fa000000-0000-4000-8000-00000000000a' $$,
  '42501', null, 'a sessão não muda de campanha');

select * from finish();
rollback;
