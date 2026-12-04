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
select plan(13);

-- Criação pela função create_campaign (ADR-43)
select pg_temp.login_as('f0000000-0000-4000-8000-000000000002');
select isnt(
  public.create_campaign('Nova', (select id from public.rulesets where name = 'Naruto Shinobi no Sho')),
  null, 'qualquer usuário cria uma campanha');
select is(
  (select role::text from public.campaign_members m
   join public.campaigns c on c.id = m.campaign_id
   where c.name = 'Nova' and m.user_id = 'f0000000-0000-4000-8000-000000000002'),
  'gm', 'quem cria a campanha vira o mestre dela');
select throws_ok(
  $$ insert into public.campaigns (name, ruleset_id)
     select 'Direta', id from public.rulesets limit 1 $$,
  '42501', null, 'não cria campanha por insert direto');

-- Leitura e isolamento
select is((select count(*)::int from public.campaigns where id = 'fa000000-0000-4000-8000-00000000000a'), 1, 'jogador lê a própria campanha');
select is((select count(*)::int from public.campaigns where id = 'fb000000-0000-4000-8000-00000000000b'), 0, 'jogador não lê campanha alheia');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000003');
select is((select count(*)::int from public.campaigns where id in ('fa000000-0000-4000-8000-00000000000a', 'fb000000-0000-4000-8000-00000000000b')), 1,
  'mestre da B só enxerga a B');

-- Escrita
select pg_temp.login_as('f0000000-0000-4000-8000-000000000002');
update public.campaigns set name = 'Pelo jogador' where id = 'fa000000-0000-4000-8000-00000000000a';
delete from public.campaigns where id = 'fa000000-0000-4000-8000-00000000000a';
select pg_temp.login_as('f0000000-0000-4000-8000-000000000003');
update public.campaigns set name = 'Pelo mestre da B' where id = 'fa000000-0000-4000-8000-00000000000a';
reset role;
select is((select name from public.campaigns where id = 'fa000000-0000-4000-8000-00000000000a'), 'Fixture A',
  'jogador e mestre de outra campanha não alteram nem apagam a campanha');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000001');
select lives_ok($$ update public.campaigns set name = 'Renomeada' where id = 'fa000000-0000-4000-8000-00000000000a' $$, 'mestre renomeia');
select throws_ok(
  $$ update public.campaigns set ruleset_id = gen_random_uuid() where id = 'fa000000-0000-4000-8000-00000000000a' $$,
  '42501', null, 'mestre não troca o sistema de regras da campanha');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000003');
select lives_ok($$ delete from public.campaigns where id = 'fb000000-0000-4000-8000-00000000000b' $$,
  'mestre apaga a própria campanha, e os membros vão junto sem barrar no último mestre');
reset role;
select is((select count(*)::int from public.campaign_members where campaign_id = 'fb000000-0000-4000-8000-00000000000b'), 0,
  'apagar a campanha remove os membros');

select pg_temp.login_anon();
select throws_ok(
  $$ select public.create_campaign('Anon', gen_random_uuid()) $$,
  '42501', null, 'anon não cria campanha');
select throws_ok('select * from public.campaigns', '42501', null, 'anon não lê campanhas');

select * from finish();
rollback;
