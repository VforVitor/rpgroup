-- Anotações de sessão (ADR-53): qualquer membro envia em nome próprio; o jogador lê e apaga só as
-- que enviou; o mestre lê e apaga todas; ninguém edita.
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
--   gm_a  mestre da campanha A
--   p1    jogador da campanha A
--   p2    jogador da campanha A
--   gm_b  mestre da campanha B, sem nada na A
insert into auth.users (id, email) values
  ('f0000000-0000-4000-8000-000000000001', 'gm_a@test.local'),
  ('f0000000-0000-4000-8000-000000000002', 'p1@test.local'),
  ('f0000000-0000-4000-8000-000000000003', 'p2@test.local'),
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
  ('fa000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000003', 'player'),
  ('fb000000-0000-4000-8000-00000000000b', 'f0000000-0000-4000-8000-000000000004', 'gm');

insert into public.sessions (id, campaign_id, number) values
  ('f5000000-0000-4000-8000-0000000000a1', 'fa000000-0000-4000-8000-00000000000a', 1),
  ('f5000000-0000-4000-8000-0000000000a2', 'fa000000-0000-4000-8000-00000000000a', 2),
  ('f5000000-0000-4000-8000-0000000000b1', 'fb000000-0000-4000-8000-00000000000b', 1);

-- Anotação do mestre da B, na B: ninguém da A pode ver.
insert into public.campaign_documents (id, campaign_id, session_id, content, created_by) values
  ('f6000000-0000-4000-8000-0000000000b1', 'fb000000-0000-4000-8000-00000000000b', 'f5000000-0000-4000-8000-0000000000b1',
   'Segredo da B', 'f0000000-0000-4000-8000-000000000004');

select plan(24);

-- Envio
select pg_temp.login_as('f0000000-0000-4000-8000-000000000002');
select lives_ok($$ insert into public.campaign_documents (campaign_id, session_id, content)
  values ('fa000000-0000-4000-8000-00000000000a', 'f5000000-0000-4000-8000-0000000000a1', 'Anotação do p1') $$,
  'jogador envia anotação na própria campanha');
select is((select created_by from public.campaign_documents where content = 'Anotação do p1'),
  'f0000000-0000-4000-8000-000000000002'::uuid, 'o autor é quem enviou');
select throws_ok($$ insert into public.campaign_documents (campaign_id, session_id, content, created_by)
  values ('fa000000-0000-4000-8000-00000000000a', 'f5000000-0000-4000-8000-0000000000a1', 'Em nome do p2', 'f0000000-0000-4000-8000-000000000003') $$,
  '42501', null, 'jogador não envia em nome de outro');
select throws_ok($$ insert into public.campaign_documents (campaign_id, session_id, content, created_at)
  values ('fa000000-0000-4000-8000-00000000000a', 'f5000000-0000-4000-8000-0000000000a1', 'Data falsa', '2020-01-01') $$,
  '42501', null, 'jogador não escolhe a data do envio');
select throws_ok($$ insert into public.campaign_documents (campaign_id, session_id, content)
  values ('fb000000-0000-4000-8000-00000000000b', 'f5000000-0000-4000-8000-0000000000b1', 'Na B') $$,
  '42501', null, 'jogador não envia anotação em campanha alheia');
select throws_ok($$ insert into public.campaign_documents (campaign_id, session_id, content)
  values ('fa000000-0000-4000-8000-00000000000a', 'f5000000-0000-4000-8000-0000000000b1', 'Sessão da B') $$,
  '23503', null, 'a sessão precisa ser da mesma campanha (ADR-42)');
select throws_ok($$ insert into public.campaign_documents (campaign_id, session_id, content)
  values ('fa000000-0000-4000-8000-00000000000a', 'f5000000-0000-4000-8000-0000000000a1', '   ') $$,
  '23514', null, 'anotação em branco é recusada');
select throws_ok($$ insert into public.campaign_documents (campaign_id, session_id, content)
  values ('fa000000-0000-4000-8000-00000000000a', 'f5000000-0000-4000-8000-0000000000a1', repeat('a', 20001)) $$,
  '23514', null, 'anotação acima de 20 mil caracteres é recusada');
select lives_ok($$ insert into public.campaign_documents (campaign_id, session_id, content)
  values ('fa000000-0000-4000-8000-00000000000a', 'f5000000-0000-4000-8000-0000000000a2', repeat('a', 20000)) $$,
  'anotação com 20 mil caracteres passa');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000003');
select lives_ok($$ insert into public.campaign_documents (campaign_id, session_id, content)
  values ('fa000000-0000-4000-8000-00000000000a', 'f5000000-0000-4000-8000-0000000000a1', 'Anotação do p2') $$,
  'outro jogador envia a dele');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000001');
select lives_ok($$ insert into public.campaign_documents (campaign_id, session_id, content)
  values ('fa000000-0000-4000-8000-00000000000a', 'f5000000-0000-4000-8000-0000000000a1', 'Anotação do mestre') $$,
  'mestre envia anotação');

-- Leitura
select is((select array_agg(content order by content) from public.campaign_documents where session_id = 'f5000000-0000-4000-8000-0000000000a1'),
  array['Anotação do mestre', 'Anotação do p1', 'Anotação do p2'], 'mestre lê as anotações de todos');
select is((select count(*)::int from public.campaign_documents where campaign_id = 'fb000000-0000-4000-8000-00000000000b'), 0,
  'mestre da A não lê anotações da B');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000002');
select is((select array_agg(content) from public.campaign_documents where session_id = 'f5000000-0000-4000-8000-0000000000a1'),
  array['Anotação do p1'], 'jogador lê só a anotação que enviou, nem a do outro jogador nem a do mestre');

-- Sem edição
select throws_ok($$ update public.campaign_documents set content = 'Mudou' where content = 'Anotação do p1' $$,
  '42501', null, 'o autor não edita a anotação');

-- Exclusão
delete from public.campaign_documents where content = 'Anotação do p2';
delete from public.campaign_documents where content = 'Anotação do mestre';
select pg_temp.login_as('f0000000-0000-4000-8000-000000000004');
delete from public.campaign_documents where content = 'Anotação do p1';
reset role;
select is((select count(*)::int from public.campaign_documents where content in ('Anotação do p1', 'Anotação do p2', 'Anotação do mestre')), 3,
  'jogador não apaga a anotação de outro nem a do mestre; mestre de outra campanha não apaga');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000002');
delete from public.campaign_documents where content = 'Anotação do p1';
reset role;
select is((select count(*)::int from public.campaign_documents where content = 'Anotação do p1'), 0,
  'o autor apaga a própria anotação');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000001');
delete from public.campaign_documents where content = 'Anotação do p2';
reset role;
select is((select count(*)::int from public.campaign_documents where content = 'Anotação do p2'), 0,
  'o mestre apaga a anotação de um jogador');

-- Quem saiu da campanha
insert into public.campaign_documents (id, campaign_id, session_id, content, created_by) values
  ('f6000000-0000-4000-8000-000000000004', 'fa000000-0000-4000-8000-00000000000a', 'f5000000-0000-4000-8000-0000000000a1',
   'Do p2, antes de sair', 'f0000000-0000-4000-8000-000000000003');
delete from public.campaign_members
  where campaign_id = 'fa000000-0000-4000-8000-00000000000a' and user_id = 'f0000000-0000-4000-8000-000000000003';
select pg_temp.login_as('f0000000-0000-4000-8000-000000000003');
select is((select count(*)::int from public.campaign_documents), 0, 'quem saiu da campanha não lê nem as próprias anotações');
select throws_ok($$ insert into public.campaign_documents (campaign_id, session_id, content)
  values ('fa000000-0000-4000-8000-00000000000a', 'f5000000-0000-4000-8000-0000000000a1', 'Depois de sair') $$,
  '42501', null, 'quem saiu da campanha não envia');
delete from public.campaign_documents where id = 'f6000000-0000-4000-8000-000000000004';
reset role;
select is((select count(*)::int from public.campaign_documents where id = 'f6000000-0000-4000-8000-000000000004'), 1,
  'quem saiu da campanha não apaga as próprias anotações');
select pg_temp.login_as('f0000000-0000-4000-8000-000000000001');
select is((select content from public.campaign_documents where id = 'f6000000-0000-4000-8000-000000000004'), 'Do p2, antes de sair',
  'o mestre continua vendo a anotação de quem saiu');

-- A anotação pertence à sessão
reset role;
delete from public.sessions where id = 'f5000000-0000-4000-8000-0000000000a1';
select is((select count(*)::int from public.campaign_documents where session_id = 'f5000000-0000-4000-8000-0000000000a1'), 0,
  'apagar a sessão apaga as anotações dela');
select is((select count(*)::int from public.campaign_documents where session_id = 'f5000000-0000-4000-8000-0000000000a2'), 1,
  'as anotações de outra sessão ficam');

select * from finish();
rollback;
