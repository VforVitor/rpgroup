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

-- Nomes da busca, na ordem devolvida.
create function pg_temp.found(p_query text, p_limit integer default 20) returns text[] language sql as $$
  select coalesce(array_agg(name), '{}') from public.search_rule_entries(p_query, p_limit);
$$;

-- Fixtures inventadas, com palavras que não aparecem no seed. Desfeitas pelo rollback.
--   player_a  jogador de uma campanha do Shinobi no Sho
--   gm_x      mestre de uma campanha de outro sistema
--   loner     usuário sem campanha
insert into auth.users (id, email) values
  ('f0000000-0000-4000-8000-000000000001', 'player_a@test.local'),
  ('f0000000-0000-4000-8000-000000000002', 'gm_x@test.local'),
  ('f0000000-0000-4000-8000-000000000003', 'loner@test.local');

insert into public.rulesets (id, name, language) values
  ('ff000000-0000-4000-8000-0000000000ff', 'Sistema de Teste', 'simple');

insert into public.campaigns (id, ruleset_id, name)
select 'fa000000-0000-4000-8000-00000000000a', r.id, 'Fixture A'
from public.rulesets r where r.name = 'Naruto Shinobi no Sho';
insert into public.campaigns (id, ruleset_id, name) values
  ('fb000000-0000-4000-8000-00000000000b', 'ff000000-0000-4000-8000-0000000000ff', 'Fixture X');

insert into public.campaign_members (campaign_id, user_id, role) values
  ('fa000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000001', 'player'),
  ('fb000000-0000-4000-8000-00000000000b', 'f0000000-0000-4000-8000-000000000002', 'gm');

insert into public.rule_entries (ruleset_id, kind, name, source_path, source, body, language)
select r.id, v.kind, v.name, v.path, 'Livro Fixture, p. 1', v.body, r.language
from public.rulesets r
cross join (values
  ('effect', 'Zarabatana',             'Fixture > Zarabatana',  'Sopro de dardos.'),
  ('effect', 'Zarabatana de Raios',  'Fixture > Raios',     'Dardos elétricos.'),
  ('rule',   'Regra dos Dardos',       'Fixture > Dardos',      'Quem usa a Zarabatana de Raios acerta mais.'),
  ('effect', 'Ácido Bórico',           'Fixture > Ácido',       'Corrói o metal do alvo.')
) as v (kind, name, path, body)
where r.name = 'Naruto Shinobi no Sho';
insert into public.rule_entries (ruleset_id, kind, name, source_path, source, body, language)
select r.id, 'rule', 'Pergaminho ' || n, 'Fixture > Pergaminho ' || n, 'Livro Fixture, p. 2', 'Texto do pergaminho.', r.language
from public.rulesets r cross join generate_series(1, 55) n
where r.name = 'Naruto Shinobi no Sho';
insert into public.rule_entries (ruleset_id, kind, name, source_path, source, body, language) values
  ('ff000000-0000-4000-8000-0000000000ff', 'rule', 'Zarabatana Secreta', 'X > Zarabatana', 'Livro X, p. 1',
   'Só do outro sistema.', 'simple');

select plan(18);

select is((select prosecdef from pg_proc where oid = 'public.search_rule_entries(text, integer)'::regprocedure), false,
  'a busca é security invoker: roda com as permissões de quem chama (ADR-14)');

-- Ordem
select pg_temp.login_as('f0000000-0000-4000-8000-000000000001');
select is(pg_temp.found('zarabatana'),
  array['Zarabatana', 'Zarabatana de Raios', 'Regra dos Dardos'],
  'nome igual primeiro, depois os que começam com a consulta, depois os que só a citam no texto');
select is(pg_temp.found('Zarabatana de Raios'),
  array['Zarabatana de Raios', 'Regra dos Dardos'],
  'o nome exato vem antes de uma entrada que o cita');
select is(pg_temp.found('  ZARABATANA  '), pg_temp.found('zarabatana'),
  'ignora maiúsculas e espaços nas pontas');
select is((select array_agg(n order by n) from unnest(pg_temp.found('raio')) n), array['Regra dos Dardos', 'Zarabatana de Raios'],
  'a busca em português encontra variações da palavra');

-- Acentos (ADR-46)
select is(pg_temp.found('acido'), array['Ácido Bórico'], 'acha o nome sem os acentos');
select is(pg_temp.found('ACIDO BORICO'), array['Ácido Bórico'], 'nome igual sem acentos e sem diferença de maiúsculas');
select is(pg_temp.found('Ácido'), pg_temp.found('acido'), 'com ou sem acento, o mesmo resultado');
select is(pg_temp.found('corroi'), array['Ácido Bórico'], 'acha pelo texto sem os acentos');
select is(pg_temp.found('ácidos bóricos'), array['Ácido Bórico'], 'acentos e variação da palavra juntos (plural)');

-- Limites
select is(pg_temp.found(''), '{}'::text[], 'consulta vazia não devolve nada');
select is(pg_temp.found('   '), '{}'::text[], 'consulta só com espaços não devolve nada');
select is(pg_temp.found(repeat('a', 101)), '{}'::text[], 'consulta com mais de 100 caracteres não devolve nada');
select is(cardinality(pg_temp.found('pergaminho', 1)), 1, 'respeita o limite pedido');
select is(cardinality(pg_temp.found('pergaminho', 1000)), 50, 'nunca devolve mais de 50');

-- RLS: a função não amplia o acesso
select is(pg_temp.found('secreta'), '{}'::text[], 'o jogador não acha entradas de outro sistema de regras');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000003');
select is(pg_temp.found('zarabatana'), '{}'::text[], 'usuário sem campanha não acha nada');

select pg_temp.login_anon();
select throws_ok($$ select * from public.search_rule_entries('zarabatana') $$, '42501', null, 'anon não executa a busca');

select * from finish();
rollback;
