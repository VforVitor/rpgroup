-- Convites e entrada numa campanha por código (ADR-50).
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
--   player_a  jogador da campanha A
--   newcomer  ainda sem campanha
--   gm_b      mestre da campanha B
insert into auth.users (id, email) values
  ('f0000000-0000-4000-8000-000000000001', 'gm_a@test.local'),
  ('f0000000-0000-4000-8000-000000000002', 'player_a@test.local'),
  ('f0000000-0000-4000-8000-000000000003', 'newcomer@test.local'),
  ('f0000000-0000-4000-8000-000000000004', 'gm_b@test.local');

insert into public.campaigns (id, ruleset_id, name)
select v.id, r.id, v.name
from public.rulesets r,
     (values ('fa000000-0000-4000-8000-00000000000a'::uuid, 'Fixture A'),
             ('fb000000-0000-4000-8000-00000000000b'::uuid, 'Fixture B')) v (id, name)
where r.name = 'Naruto Shinobi no Sho';

insert into public.campaign_members (campaign_id, user_id, role) values
  ('fa000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000001', 'gm'),
  ('fa000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000002', 'player'),
  ('fb000000-0000-4000-8000-00000000000b', 'f0000000-0000-4000-8000-000000000004', 'gm');

-- Um convite vencido da campanha A, com código conhecido.
insert into public.campaign_invites (campaign_id, code_hash, created_by, created_at, expires_at)
values ('fa000000-0000-4000-8000-00000000000a', extensions.digest('vencido', 'sha256'),
        'f0000000-0000-4000-8000-000000000001', now() - interval '8 days', now() - interval '1 day');

create temp table codes (name text primary key, code text, id uuid);
grant all on codes to authenticated;

select plan(24);

select is((select prosecdef from pg_proc where oid = 'public.create_campaign_invite(uuid)'::regprocedure), false,
  'gerar convite é security invoker: o RLS decide quem gera');
select is((select prosecdef from pg_proc where oid = 'public.join_campaign(text)'::regprocedure), true,
  'entrar é security definer, como create_campaign (ADR-43)');

-- Gerar
select pg_temp.login_as('f0000000-0000-4000-8000-000000000001');
insert into codes select 'a', code, id from public.create_campaign_invite('fa000000-0000-4000-8000-00000000000a');
select matches((select code from codes where name = 'a'), '^[0-9a-f]{32}$', 'o mestre gera um código de 128 bits');
select ok(
  (select expires_at from public.campaign_invites where id = (select id from codes where name = 'a'))
    between now() + interval '7 days' - interval '1 minute' and now() + interval '7 days',
  'o convite vale 7 dias');
insert into codes select 'a2', code, id from public.create_campaign_invite('fa000000-0000-4000-8000-00000000000a');
select isnt((select code from codes where name = 'a2'), (select code from codes where name = 'a'), 'cada convite tem um código novo');
select is((select count(*)::int from public.campaign_invites where campaign_id = 'fa000000-0000-4000-8000-00000000000a'), 3,
  'o mestre lê os convites da campanha');
select throws_ok('select code_hash from public.campaign_invites', '42501', null, 'nem o mestre lê o hash do código');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000002');
select throws_ok($$ select * from public.create_campaign_invite('fa000000-0000-4000-8000-00000000000a') $$,
  '42501', null, 'o jogador não gera convite');
select is((select count(*)::int from public.campaign_invites), 0, 'o jogador não lê convites');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000004');
select throws_ok($$ select * from public.create_campaign_invite('fa000000-0000-4000-8000-00000000000a') $$,
  '42501', null, 'o mestre de outra campanha não gera convite para a A');
select throws_ok(
  $$ insert into public.campaign_invites (campaign_id, code_hash, expires_at)
     values ('fb000000-0000-4000-8000-00000000000b', extensions.digest('x', 'sha256'), now() + interval '1 year') $$,
  '42501', null, 'ninguém escolhe a validade do convite');

-- Entrar
select pg_temp.login_as('f0000000-0000-4000-8000-000000000003');
select is(public.join_campaign((select code from codes where name = 'a')), 'fa000000-0000-4000-8000-00000000000a'::uuid,
  'quem tem o código entra e recebe o id da campanha');
select is(
  (select role::text from public.campaign_members
   where campaign_id = 'fa000000-0000-4000-8000-00000000000a' and user_id = 'f0000000-0000-4000-8000-000000000003'),
  'player', 'entra como jogador');
select is(public.join_campaign('  ' || upper((select code from codes where name = 'a')) || ' '), 'fa000000-0000-4000-8000-00000000000a'::uuid,
  'o código vale sem diferença de maiúsculas e espaços, e entrar de novo não dá erro');
select is((select count(*)::int from public.campaign_members where user_id = 'f0000000-0000-4000-8000-000000000003'), 1,
  'entrar de novo não duplica o membro');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000001');
select is(public.join_campaign((select code from codes where name = 'a')), 'fa000000-0000-4000-8000-00000000000a'::uuid,
  'o mestre que usa o próprio código não perde nada');
select is(
  (select role::text from public.campaign_members
   where campaign_id = 'fa000000-0000-4000-8000-00000000000a' and user_id = 'f0000000-0000-4000-8000-000000000001'),
  'gm', 'e continua mestre');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000004');
select throws_ok($$ select public.join_campaign('vencido') $$, '22023', 'convite inválido', 'convite vencido não vale');
select throws_ok($$ select public.join_campaign('0123456789abcdef0123456789abcdef') $$, '22023', 'convite inválido',
  'código errado dá o mesmo erro');
select throws_ok($$ select public.join_campaign(null) $$, '22023', 'convite inválido', 'código vazio dá o mesmo erro');

-- Revogar
select pg_temp.login_as('f0000000-0000-4000-8000-000000000002');
delete from public.campaign_invites;
select pg_temp.login_as('f0000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.campaign_invites), 3, 'o jogador não revoga convites');
select lives_ok($$ delete from public.campaign_invites where id = (select id from codes where name = 'a2') $$,
  'o mestre revoga um convite');
select pg_temp.login_as('f0000000-0000-4000-8000-000000000004');
select throws_ok(format('select public.join_campaign(%L)', (select code from codes where name = 'a2')),
  '22023', 'convite inválido', 'convite revogado não vale');

select pg_temp.login_anon();
select throws_ok($$ select public.join_campaign('qualquer') $$, '42501', null, 'anon não entra em campanha');

select * from finish();
rollback;
