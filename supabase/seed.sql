-- Dados de teste para o ambiente local. Nunca roda em staging nem em produção.
--
-- Usuários de teste. Na tela, entre com o código de 6 dígitos (ADR-44): o e-mail chega no
-- Mailpit local, em http://127.0.0.1:54324. A senha existe só aqui, para os testes
-- automatizados entrarem sem e-mail (senha de todos: senha-de-teste):
--   ana@rpgroup.test    mestre da Campanha A, jogadora da Campanha B
--   bruno@rpgroup.test  jogador da Campanha A, mestre da Campanha B
--   carla@rpgroup.test  jogadora da Campanha A
--   davi@rpgroup.test   sem campanha: não vê nada das campanhas nem do livro
--
-- Personagens: Kenji (PC da Carla) e Ryuu Sombrio (NPC oculto) na Campanha A; Hana (PC da Ana) na B.
--
-- Anotações: a sessão 2 da Campanha A tem uma da Carla e uma do Bruno.
--
-- Ana e Bruno mostram o papel por campanha (ADR-06): a mesma pessoa é mestre numa e jogadora noutra.

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
)
select
  '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
  extensions.crypt('senha-de-teste', extensions.gen_salt('bf')), now(),
  '{"provider": "email", "providers": ["email"]}', jsonb_build_object('display_name', u.display_name),
  now(), now(), '', '', '', ''
from (values
  ('a0000000-0000-4000-8000-000000000001'::uuid, 'ana@rpgroup.test',   'Ana'),
  ('a0000000-0000-4000-8000-000000000002'::uuid, 'bruno@rpgroup.test', 'Bruno'),
  ('a0000000-0000-4000-8000-000000000003'::uuid, 'carla@rpgroup.test', 'Carla'),
  ('a0000000-0000-4000-8000-000000000004'::uuid, 'davi@rpgroup.test',  'Davi')
) as u (id, email, display_name);

insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), u.id, u.id::text, 'email',
       jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
       now(), now(), now()
from auth.users u
where u.email like '%@rpgroup.test';

insert into public.campaigns (id, ruleset_id, name)
select c.id, r.id, c.name
from public.rulesets r
cross join (values
  ('c0000000-0000-4000-8000-00000000000a'::uuid, 'Campanha A'),
  ('c0000000-0000-4000-8000-00000000000b'::uuid, 'Campanha B')
) as c (id, name)
where r.name = 'Naruto Shinobi no Sho';

insert into public.campaign_members (campaign_id, user_id, role) values
  ('c0000000-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-000000000001', 'gm'),
  ('c0000000-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-000000000002', 'player'),
  ('c0000000-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-000000000003', 'player'),
  ('c0000000-0000-4000-8000-00000000000b', 'a0000000-0000-4000-8000-000000000002', 'gm'),
  ('c0000000-0000-4000-8000-00000000000b', 'a0000000-0000-4000-8000-000000000001', 'player');

insert into public.sessions (campaign_id, number, played_on) values
  ('c0000000-0000-4000-8000-00000000000a', 1, '2026-10-17'),
  ('c0000000-0000-4000-8000-00000000000a', 2, '2026-11-21'),
  ('c0000000-0000-4000-8000-00000000000b', 1, '2026-11-07');

-- Entradas do livro inventadas, para a busca funcionar no ambiente local sem o PDF.
-- As de verdade vêm do script de ingestão (apps/api/scripts/ingest-book.ts).
insert into public.rule_entries (id, ruleset_id, parent_id, kind, name, source_path, source, data, body, language)
select v.id, r.id, v.parent_id, v.kind, v.name, v.source_path, v.source, v.data, v.body, r.language
from public.rulesets r
cross join (values
  ('e0000000-0000-4000-8000-000000000001'::uuid, null::uuid, 'power', 'Ninpou (Arte Ninja)',
   'Poderes > Ninpou (Arte Ninja)', 'Livro Básico, p. 91', '{}'::jsonb,
   'Texto inventado do poder Ninpou para o ambiente local.'),
  ('e0000000-0000-4000-8000-000000000002'::uuid, 'e0000000-0000-4000-8000-000000000001'::uuid, 'effect', 'Canhão',
   'Poderes > Ninpou (Arte Ninja) > Canhão', 'Livro Básico, p. 95',
   '{"level": 1, "action": "Padrão", "damage": "comum do poder"}'::jsonb,
   'Texto inventado: um disparo do elemento contra um alvo.'),
  ('e0000000-0000-4000-8000-000000000003'::uuid, null::uuid, 'aptitude', 'Acuidade',
   'Aptidões > Acuidade', 'Livro Básico, p. 61', '{"category": "combate", "prerequisite": "Destreza 3"}'::jsonb,
   'Texto inventado: usar a Destreza no lugar da Força em armas leves.')
) as v (id, parent_id, kind, name, source_path, source, data, body)
where r.name = 'Naruto Shinobi no Sho';

-- Personagens inventados. Na Campanha A, o PC da Carla conhece o Canhão como "Kaminari Dama", e o
-- NPC oculto do mestre o conhece como "Sombra Venenosa": jogadores não veem nem um nem o outro.
-- Na Campanha B, o PC da Ana, para conferir o isolamento entre campanhas.
insert into public.characters (id, campaign_id, kind, owner_user_id, name, visibility) values
  ('d0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-00000000000a', 'pc',
   'a0000000-0000-4000-8000-000000000003', 'Kenji', 'public'),
  ('d0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-00000000000a', 'npc',
   null, 'Ryuu Sombrio', 'gm_only'),
  ('d0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-00000000000b', 'pc',
   'a0000000-0000-4000-8000-000000000001', 'Hana', 'public');

insert into public.character_techniques (id, character_id, campaign_id, entry_id, custom_name, power_level) values
  ('d1000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001',
   'c0000000-0000-4000-8000-00000000000a', 'e0000000-0000-4000-8000-000000000002', 'Kaminari Dama', 1),
  ('d1000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000002',
   'c0000000-0000-4000-8000-00000000000a', 'e0000000-0000-4000-8000-000000000002', 'Sombra Venenosa', 2),
  ('d1000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000003',
   'c0000000-0000-4000-8000-00000000000b', 'e0000000-0000-4000-8000-000000000002', 'Dança das Folhas', 1);

-- Anotações da sessão 2 da Campanha A: uma da Carla e uma do Bruno. Cada um vê só a sua; a Ana,
-- mestre, vê as duas (ADR-53).
insert into public.campaign_documents (id, campaign_id, session_id, content, created_by)
select d.id, s.campaign_id, s.id, d.content, d.created_by
from public.sessions s
cross join (values
  ('d4000000-0000-4000-8000-000000000001'::uuid, 'a0000000-0000-4000-8000-000000000003'::uuid,
   'Kenji enfrentou o Ryuu Sombrio na ponte e aprendeu a Kaminari Dama.'),
  ('d4000000-0000-4000-8000-000000000002'::uuid, 'a0000000-0000-4000-8000-000000000002'::uuid,
   'O grupo chegou à vila da névoa depois da luta na ponte.')
) as d (id, created_by, content)
where s.campaign_id = 'c0000000-0000-4000-8000-00000000000a' and s.number = 2;
