# Assistente de RPG de mesa

Assistente para mesas de RPG: consulta de regras, histórico das sessões e fichas de personagem, para mestres e jogadores. Projeto pessoal e de estudo. Primeiro sistema de regras: Naruto Shinobi no Sho.

## Antes de mudar qualquer coisa

- O design está em `docs/`. Leia o documento relevante antes de propor mudanças:
  - `docs/visao-do-produto.md` — problema, casos de uso e escopo
  - `docs/arquitetura.md` — modelo de dados, permissões, fluxos e segurança
  - `docs/plano-de-fases.md` — a fase atual e seus critérios de aceite
  - `docs/adr/` — decisões tomadas, com o motivo de cada uma
- Não contradiga um ADR. Se uma decisão parecer errada, pare e pergunte, explicando por quê.
- Trabalhe só no escopo da fase atual. Não crie código, pastas ou abstrações "para o futuro".

## Como trabalhar

- Mostre o plano antes de executar. Passos pequenos.
- Não instale dependências que não foram pedidas. Se precisar de uma, pergunte e justifique.
- Explique as decisões não óbvias no próprio plano ou no PR, não só no código.
- Toda mudança vem com testes. Ao terminar, rode lint, checagem de tipos e testes.

## Stack

- Monorepo com npm workspaces: `apps/web` (frontend) e `apps/api` (backend).
- Frontend: React com Vite (SPA). Sem Next.js.
- Backend: Hono em Node, como servidor contínuo.
- Banco: Supabase (Postgres, pgvector, autenticação e RLS).
- Validação: Zod.
- Login: código de 6 dígitos enviado por e-mail, sem senha (ADR-44).
- Hospedagem: Vercel (frontend), Render (backend).

## Regras invioláveis

**Banco**

- Migrações ficam em `supabase/migrations/`, uma mudança por arquivo.
- Uma migração já commitada **nunca** é editada. Correções são feitas com uma nova migração.
- Nunca altere o banco fora de uma migração.
- Dados de teste ficam no seed, nunca em migrações. Dados de referência necessários em produção (como o registro do sistema de regras) entram por migração.
- Toda tabela com dados de usuário tem RLS habilitado e testes pgTAP para as suas políticas.
- Tabelas filhas que repetem o `campaign_id` do pai usam chave estrangeira composta `(pai_id, campaign_id)` (ADR-42). Nunca confie no código para manter essa coluna consistente.

**Permissões**

- Consultas feitas em nome de um usuário usam o JWT dele. Nunca a `service_role`.
- A `service_role` só é usada no script de ingestão do livro.
- Funções SQL de busca são `security invoker`. Funções auxiliares de RLS e triggers que precisam ignorar o RLS ficam no schema `private`, são `security definer` com `search_path` vazio e devolvem só verdadeiro ou falso sobre quem chama (ADR-43).
- Filtros da aplicação só restringem o que o RLS permite; nunca ampliam.
- Processos sem usuário logado que entregam dados a usuários consultam como cada usuário. Nunca reimplemente a autorização no código.
- Testes de permissão usam usuários de teste com JWT, nunca a `service_role`.

**Segredos**

- Nenhum segredo no frontend nem no repositório. O frontend só conhece a URL do backend, a URL do Supabase e a chave anon.
- A chave do provedor de LLM e a `service_role` ficam só no backend.

**LLM**

- Não use LLM onde código, SQL ou busca textual resolvem.
- Toda saída de LLM é validada por schema antes de ser usada ou gravada.
- O que o LLM propõe para gravação (eventos, resumos, decisões) nasce como `proposed` e só vale depois da aprovação do mestre. Eventos nascem `gm_only`.
- O assistente é somente leitura.
- Conteúdo recuperado entra no prompt como dado delimitado, nunca como instrução.
- Citações devolvidas pelo modelo são conferidas contra os resultados da busca.
- Decisões do mestre prevalecem sobre o texto do livro, dentro da campanha.
- A interface não carrega imagens nem recursos externos nas respostas do assistente.
- Logs registram ids, métricas e custos, nunca o conteúdo de material reservado ao mestre.

## Domínio

- O papel (mestre ou jogador) é por campanha, em `campaign_members`.
- A ficha guarda só o estado atual do personagem. O jogador aplica as mudanças do próprio personagem, validadas pelo módulo do sistema, e cada mudança fica no histórico (ADR-54).
- A técnica do personagem (com nome personalizado) é separada da definição do livro.
- Tudo o que é específico de um sistema de regras (schemas, cálculos, regras como o custo de chakra) fica no módulo do sistema, não no núcleo.

## Comandos

Rode tudo a partir da raiz do repositório. O Supabase local precisa do Docker rodando.

- Instalar: `npm install`
- Subir o Supabase local: `npx supabase start` (parar: `npx supabase stop`)
- Ver URLs e chaves locais: `npx supabase status`
- Resetar o banco (aplica todas as migrações e o seed do zero): `npx supabase db reset`
- Testes do banco (pgTAP): `npx supabase test db`
- Nova migração: `npx supabase migration new <nome>`
- Lint, tipos e testes unitários: `npm run lint`, `npm run typecheck`, `npm test`
- Testes de integração da API (Supabase local rodando, com `SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY` no ambiente): `npm run test:integration -w @rpgroup/api`
- API local: copie `apps/api/.env.example` para `apps/api/.env` e rode `npm run dev -w @rpgroup/api` (precisa do Node 26, de `.nvmrc`)
- Frontend local: copie `apps/web/.env.example` para `apps/web/.env.local` e rode `npm run dev -w @rpgroup/web` (abre em `http://localhost:5173`, a origem que a API libera no CORS por `WEB_ORIGIN`)
- Ingestão do Livro Básico (o PDF fica fora do repositório): `npm run ingest:book -w @rpgroup/api -- --pdf <arquivo.pdf> --dry-run` só escreve os relatórios; sem `--dry-run`, grava com `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` do ambiente
- Teste de regressão da ingestão contra o PDF real (pulado sem o PDF, como no CI): `$env:LIVRO_BASICO_PDF = "<arquivo.pdf>"` e depois `npm test -w @rpgroup/api`
- Validar uma ficha do Shinobi no Sho escrita em JSON (formato em `apps/api/src/systems/naruto-sns/sheet.ts`; sem rede nem banco): `npm run validate:sheet -w @rpgroup/api -- <ficha.json>`
- Build: `npm run build`
- Guarda das migrações (a mesma do CI; falha se uma migração da main foi alterada): `npm run check:migrations -- origin/main`
- CI: `.github/workflows/ci.yml` (lint, tipos, testes, auditoria, migrações, banco e build) e `codeql.yml` (análise de segurança)
- Deploy: `.github/workflows/deploy.yml`, depois do CI na `main` (staging, depois produção; ADR-45 e `docs/operacao.md`)
- E-mails do Supabase local (códigos de login): Mailpit em `http://127.0.0.1:54324`
- Ambientes hospedados, deploy e rollback: `docs/operacao.md`
- Smoke test contra um ambiente publicado: `npm run smoke` (variáveis em `scripts/smoke.ts`)

Usuários de teste do seed: veja o cabeçalho de `supabase/seed.sql`.
