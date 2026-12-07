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

-- Nomes da busca, na ordem devolvida.
create function pg_temp.found(p_query text) returns text[] language sql as $$
  select coalesce(array_agg(name), '{}') from public.search_rule_entries(p_query);
$$;

-- Técnicas que bateram numa entrada da busca.
create function pg_temp.techniques(p_query text, p_entry text) returns jsonb language sql as $$
  select techniques from public.search_rule_entries(p_query) where name = p_entry;
$$;

-- Fixtures inventadas, com palavras que não aparecem no seed. Desfeitas pelo rollback.
--   gm_a      mestre da campanha A
--   player_a  jogador da campanha A, dono do PC "Kenji Fixture"
--   player_b  jogador da campanha B, do mesmo sistema, sem personagens
insert into auth.users (id, email) values
  ('f0000000-0000-4000-8000-000000000001', 'gm_a@test.local'),
  ('f0000000-0000-4000-8000-000000000002', 'player_a@test.local'),
  ('f0000000-0000-4000-8000-000000000003', 'player_b@test.local');

insert into public.campaigns (id, ruleset_id, name)
select v.id, r.id, v.name
from public.rulesets r,
     (values ('fa000000-0000-4000-8000-00000000000a'::uuid, 'Fixture A'),
             ('fb000000-0000-4000-8000-00000000000b'::uuid, 'Fixture B')) v (id, name)
where r.name = 'Naruto Shinobi no Sho';

insert into public.campaign_members (campaign_id, user_id, role) values
  ('fa000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000001', 'gm'),
  ('fa000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000002', 'player'),
  ('fb000000-0000-4000-8000-00000000000b', 'f0000000-0000-4000-8000-000000000003', 'player');

insert into public.rule_entries (id, ruleset_id, kind, name, source_path, source, body, language)
select v.id, r.id, 'effect', v.name, v.path, 'Livro Fixture, p. 1', 'Texto de teste.', r.language
from public.rulesets r
cross join (values
  ('ec000000-0000-4000-8000-000000000001'::uuid, 'Canhão Fixture', 'Fixture > Canhão'),
  ('ec000000-0000-4000-8000-000000000002'::uuid, 'Trovoada Fixture Avançada', 'Fixture > Trovoada')
) as v (id, name, path)
where r.name = 'Naruto Shinobi no Sho';

insert into public.characters (id, campaign_id, kind, owner_user_id, name, visibility) values
  ('d0000000-0000-4000-8000-0000000000a1', 'fa000000-0000-4000-8000-00000000000a', 'pc',
   'f0000000-0000-4000-8000-000000000002', 'Kenji Fixture', 'public'),
  ('d0000000-0000-4000-8000-0000000000a2', 'fa000000-0000-4000-8000-00000000000a', 'npc',
   null, 'Vilão Fixture', 'gm_only');

insert into public.character_techniques (character_id, campaign_id, entry_id, custom_name) values
  -- O nome personalizado de uma entrada é o começo do nome de outra entrada do livro.
  ('d0000000-0000-4000-8000-0000000000a1', 'fa000000-0000-4000-8000-00000000000a',
   'ec000000-0000-4000-8000-000000000001', 'Trovoada Fixture'),
  ('d0000000-0000-4000-8000-0000000000a2', 'fa000000-0000-4000-8000-00000000000a',
   'ec000000-0000-4000-8000-000000000001', 'Névoa Venenosa Fixture'),
  -- Técnica sem nome personalizado: não atrapalha a busca.
  ('d0000000-0000-4000-8000-0000000000a1', 'fa000000-0000-4000-8000-00000000000a',
   'ec000000-0000-4000-8000-000000000002', null);

select plan(10);

-- Nome personalizado (ADR-30)
select pg_temp.login_as('f0000000-0000-4000-8000-000000000002');
select is(pg_temp.found('trovoada fixture'), array['Canhão Fixture', 'Trovoada Fixture Avançada'],
  'o nome personalizado igual à consulta leva à definição do livro, antes de uma entrada que só começa igual');
select is(pg_temp.techniques('trovoada fixture', 'Canhão Fixture'),
  '[{"customName": "Trovoada Fixture", "character": "Kenji Fixture"}]'::jsonb,
  'o resultado diz qual técnica e qual personagem bateram');
select is(pg_temp.techniques('trovoada fixture', 'Trovoada Fixture Avançada'), '[]'::jsonb,
  'uma entrada achada pelo próprio nome não traz técnicas');
select ok('Canhão Fixture' = any (pg_temp.found('TROVOADA')),
  'o começo do nome personalizado basta, sem diferença de maiúsculas');
select is(pg_temp.found('nevoa venenosa'), '{}'::text[],
  'o jogador não acha a definição pelo nome da técnica de um NPC oculto');

select pg_temp.login_as('f0000000-0000-4000-8000-000000000001');
select is(pg_temp.found('nevoa venenosa'), array['Canhão Fixture'],
  'o mestre acha pelo nome da técnica do NPC oculto, sem os acentos (ADR-46)');
select is(pg_temp.techniques('nevoa venenosa', 'Canhão Fixture'),
  '[{"customName": "Névoa Venenosa Fixture", "character": "Vilão Fixture"}]'::jsonb,
  'o nome da técnica vem como foi gravado, com acentos');
select is(pg_temp.techniques('canhão fixture', 'Canhão Fixture'), '[]'::jsonb,
  'a busca pelo nome do livro não lista técnicas que não bateram');

-- Isolamento entre campanhas
select pg_temp.login_as('f0000000-0000-4000-8000-000000000003');
select is(pg_temp.found('trovoada fixture'), array['Trovoada Fixture Avançada'],
  'quem é de outra campanha do mesmo sistema não acha pelas técnicas da campanha A');
select is(pg_temp.techniques('trovoada fixture', 'Trovoada Fixture Avançada'), '[]'::jsonb,
  'e não vê nenhuma técnica da campanha A');

select * from finish();
rollback;
