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

-- Fixtures, criadas como postgres (o script de ingestão usa a service_role, que também ignora o RLS).
-- Tudo é desfeito pelo rollback no fim do arquivo. Os textos são inventados, não vêm do livro.
--   player_a  jogador de uma campanha do Shinobi no Sho
--   gm_x      mestre de uma campanha de outro sistema, sem nada no Shinobi no Sho
--   loner     usuário sem campanha
insert into auth.users (id, email) values
  ('e0000000-0000-4000-8000-000000000001', 'player_a@test.local'),
  ('e0000000-0000-4000-8000-000000000002', 'gm_x@test.local'),
  ('e0000000-0000-4000-8000-000000000003', 'loner@test.local');

insert into public.rulesets (id, name, language) values
  ('ee000000-0000-4000-8000-0000000000ee', 'Sistema de Teste', 'simple');

insert into public.campaigns (id, ruleset_id, name)
select 'ea000000-0000-4000-8000-00000000000a', r.id, 'Fixture A'
from public.rulesets r where r.name = 'Naruto Shinobi no Sho';
insert into public.campaigns (id, ruleset_id, name) values
  ('eb000000-0000-4000-8000-00000000000b', 'ee000000-0000-4000-8000-0000000000ee', 'Fixture X');

insert into public.campaign_members (campaign_id, user_id, role) values
  ('ea000000-0000-4000-8000-00000000000a', 'e0000000-0000-4000-8000-000000000001', 'player'),
  ('eb000000-0000-4000-8000-00000000000b', 'e0000000-0000-4000-8000-000000000002', 'gm');

insert into public.rule_entries (id, ruleset_id, kind, name, source_path, source, body, language)
select 'ec000000-0000-4000-8000-000000000001', r.id, 'power', 'Raiton', 'Poderes > Raiton', 'Livro Básico, p. 1',
       'Poder de teste.', r.language
from public.rulesets r where r.name = 'Naruto Shinobi no Sho';
insert into public.rule_entries (ruleset_id, parent_id, kind, name, source_path, source, data, body, language)
select r.id, 'ec000000-0000-4000-8000-000000000001', 'effect', 'Lâmina de Raios',
       'Poderes > Raiton > Efeitos de Nível 2 > Lâmina de Raios', 'Livro Básico, p. 2',
       '{"level": 2}', 'Lâminas de teste que cortam com raios.', r.language
from public.rulesets r where r.name = 'Naruto Shinobi no Sho';
insert into public.rule_entries (ruleset_id, kind, name, source_path, source, body, language) values
  ('ee000000-0000-4000-8000-0000000000ee', 'rule', 'Regra X', 'Regras > X', 'Livro X, p. 1', 'Texto de teste.', 'simple');

select plan(13);

-- Leitura. As contagens do Shinobi no Sho olham só as fixtures, porque o seed também tem entradas.
select pg_temp.login_as('e0000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.rule_entries r join public.rulesets s on s.id = r.ruleset_id
           where s.name = 'Naruto Shinobi no Sho' and r.source_path like 'Poderes > Raiton%'), 2,
  'quem joga uma campanha do sistema lê as entradas dele');
select is((select count(*)::int from public.rule_entries where ruleset_id = 'ee000000-0000-4000-8000-0000000000ee'), 0,
  'e não lê as de outro sistema');

select pg_temp.login_as('e0000000-0000-4000-8000-000000000002');
select is((select count(*)::int from public.rule_entries), 1,
  'mestre de outro sistema lê só as entradas do próprio sistema');

select pg_temp.login_as('e0000000-0000-4000-8000-000000000003');
select is((select count(*)::int from public.rule_entries), 0, 'usuário sem campanha não lê nenhuma entrada');

select pg_temp.login_anon();
select throws_ok($$ select count(*) from public.rule_entries $$, '42501', null, 'anon não lê nada');

-- Escrita: ninguém além do script de ingestão
select pg_temp.login_as('e0000000-0000-4000-8000-000000000001');
select throws_ok($$ insert into public.rule_entries (ruleset_id, kind, name, source_path, source, body, language)
                    select ruleset_id, 'rule', 'Falsa', 'Falsa', 'x', 'x', language from public.rule_entries limit 1 $$,
  '42501', null, 'usuário não cria entrada');
select throws_ok($$ update public.rule_entries set body = 'alterado' $$, '42501', null, 'usuário não altera entrada');
select throws_ok($$ delete from public.rule_entries $$, '42501', null, 'usuário não apaga entrada');

-- Integridade, como postgres
reset role;
select throws_ok($$ insert into public.rule_entries (ruleset_id, kind, name, source_path, source, body, language)
                    select r.id, 'effect', 'Repetida', 'Poderes > Raiton', 'x', 'x', r.language
                    from public.rulesets r where r.name = 'Naruto Shinobi no Sho' $$,
  '23505', null, 'o caminho no sumário é único no sistema (chave da ingestão)');
select throws_ok($$ insert into public.rule_entries (ruleset_id, kind, name, source_path, source, body, language)
                    select r.id, 'rule', 'Idioma', 'Idioma', 'x', 'x', 'simple'
                    from public.rulesets r where r.name = 'Naruto Shinobi no Sho' $$,
  '23503', null, 'o idioma da entrada é o do sistema de regras');
select throws_ok($$ insert into public.rule_entries (ruleset_id, parent_id, kind, name, source_path, source, body, language)
                    values ('ee000000-0000-4000-8000-0000000000ee', 'ec000000-0000-4000-8000-000000000001',
                            'rule', 'Filha', 'Filha', 'x', 'x', 'simple') $$,
  '23503', null, 'o pai é do mesmo sistema de regras');

-- Busca textual na configuração do sistema (ADR-27): encontra por variação da palavra
select pg_temp.login_as('e0000000-0000-4000-8000-000000000001');
select is((select name from public.rule_entries
           where search @@ plainto_tsquery((select language from public.rulesets where name = 'Naruto Shinobi no Sho'), 'lâmina raio')),
  'Lâmina de Raios', 'a busca em português encontra a entrada por variações das palavras');
-- A consulta usa o dicionário do outro sistema ('simple'): sem o RLS, ela acharia a entrada dele.
select is((select count(*)::int from public.rule_entries where search @@ plainto_tsquery('simple', 'teste')
           and ruleset_id = 'ee000000-0000-4000-8000-0000000000ee'), 0,
  'a busca respeita o RLS');

select * from finish();
rollback;
