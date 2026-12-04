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
select plan(4);

select pg_temp.login_as('f0000000-0000-4000-8000-000000000003');
select is((select count(*)::int from public.rulesets where name = 'Naruto Shinobi no Sho'), 1,
  'qualquer usuário autenticado lê o sistema de regras criado pela migração');
select throws_ok($$ insert into public.rulesets (name) values ('Outro') $$, '42501', null,
  'usuário não cria sistema de regras');
select throws_ok($$ update public.rulesets set name = 'x' $$, '42501', null,
  'usuário não altera sistema de regras');

select pg_temp.login_anon();
select throws_ok('select * from public.rulesets', '42501', null, 'anon não lê sistemas de regras');

select * from finish();
rollback;
