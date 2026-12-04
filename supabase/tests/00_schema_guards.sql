-- Garantias gerais do schema, que valem também para tabelas futuras.
begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

select is(
  (select count(*)::int from pg_tables where schemaname = 'public' and not rowsecurity),
  0, 'todas as tabelas de public têm RLS habilitado');

select is(
  (select count(*)::int from information_schema.role_table_grants
   where table_schema = 'public' and grantee = 'anon'),
  0, 'anon não tem nenhum privilégio nas tabelas de public');

select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'private') and p.prosecdef
     and not ('search_path=""' = any (coalesce(p.proconfig, '{}')))),
  0, 'toda função security definer fixa search_path vazio');

select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'private')
     and has_function_privilege('anon', p.oid, 'execute')),
  0, 'anon não executa nenhuma função de public nem de private');

select ok(
  not has_schema_privilege('anon', 'private', 'usage'),
  'anon não usa o schema private');

select * from finish();
rollback;
