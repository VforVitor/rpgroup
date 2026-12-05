# Operação — ambientes, deploy e rollback

Como os ambientes hospedados são montados e operados. As decisões e os motivos estão nos ADRs 40, 41, 44 e 45.

Nenhum valor secreto entra neste documento nem no repositório. Os segredos ficam nos painéis dos provedores e nos GitHub Environments.

## Ambientes

| | Local | Staging | Produção |
| --- | --- | --- | --- |
| Frontend (Vercel, um projeto) | `npm run dev -w @rpgroup/web` | preview de cada PR | deploy da `main` |
| API (Render, plano gratuito) | `npm run dev -w @rpgroup/api` | `rpgroup-api-staging` | `rpgroup-api` |
| Banco e Auth (Supabase) | Docker (`npx supabase start`) | projeto `rpgroup-staging` | projeto `rpgroup-prod` |
| E-mail dos códigos | Mailpit | Brevo | Brevo |

O plano gratuito do Supabase permite dois projetos ativos e pausa um projeto depois de uma semana sem uso. Se o staging pausar, reative pelo painel.

## Montagem (uma vez)

Faça na ordem. Ative MFA com app autenticador ou passkey em cada conta **antes** de configurar qualquer coisa nela, e revise as integrações OAuth de terceiros que já existirem (ADR-40).

### 1. Contas

- [ ] GitHub: MFA ativo.
- [ ] Supabase: conta e organização, MFA ativo.
- [ ] Render: conta, MFA ativo.
- [ ] Vercel: conta (plano Hobby), MFA ativo.
- [ ] Brevo: conta (plano gratuito), MFA ativo.

### 2. Brevo (SMTP)

- [ ] Verifique o endereço remetente em *Senders & IP → Senders*. Sem domínio próprio, os e-mails podem cair no spam (ADR-45).
- [ ] Gere uma chave em *SMTP & API → SMTP*. Anote o login SMTP mostrado na mesma página; a chave vai só para o Supabase.
- [ ] *Security → Authorised IPs*: desative o bloqueio por IP. O Supabase envia de IPs que mudam, e com o bloqueio ligado a Brevo recusa o envio (`525 5.7.1 Unauthorized IP address`; o app mostra "Error sending confirmation email"). Em troca, a chave SMTP funciona de qualquer lugar: se suspeitar de vazamento, gere outra.

### 3. Supabase (repita para `rpgroup-staging` e `rpgroup-prod`)

- [ ] Crie o projeto na região `us-east-1`, com uma senha forte para o banco guardada no gerenciador de senhas. Use só letras e números: caracteres como `@ # / ? : %` quebram a string de conexão, e a guarda do deploy a recusa como URL inválida.
- [ ] *Authentication → Sign In / Providers → Email*: login por e-mail ligado, "Confirm email" ligado, tamanho do código 6, validade 600 segundos.
- [ ] *Authentication → Emails → Templates*: em **Magic link** e em **Confirm signup**, assunto `Seu código de acesso` e o conteúdo de `supabase/templates/codigo-de-acesso.html`. No staging, o assunto é `[staging] Seu código de acesso`, para não confundir os códigos dos dois ambientes.
- [ ] *Authentication → Emails → SMTP Settings*: SMTP próprio ligado, host `smtp-relay.brevo.com`, porta `587`, usuário = login SMTP da Brevo, senha = chave SMTP, remetente = o endereço verificado, nome `Assistente de RPG`.
- [ ] *Authentication → Rate Limits*: e-mails por hora em 30 (o plano gratuito da Brevo envia 300 por dia).
- [ ] *Authentication → URL Configuration*: Site URL = URL do frontend daquele ambiente (o login por código não usa link, mas o Supabase exige o campo).
- [ ] Anote a URL do projeto e a chave publishable (*Project Settings → API Keys*). São públicas.
- [ ] Copie a string de conexão do **Session pooler** (*Connect*), com a senha do banco. Os runners do GitHub não têm IPv6, e a conexão direta do Supabase é só IPv6. Ela é segredo.

### 4. Render

- [ ] *New → Blueprint*, escolha o repositório: o `render.yaml` cria `rpgroup-api-staging` e `rpgroup-api`.
- [ ] Preencha as variáveis pedidas:
  - staging: `SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY` do `rpgroup-staging`; `WEB_ORIGIN=http://localhost:5173`; `VERCEL_PREVIEW_PROJECT` e `VERCEL_PREVIEW_SCOPE` (passo 5);
  - produção: `SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY` do `rpgroup-prod`; `WEB_ORIGIN` = URL de produção da Vercel, sem barra no fim.
- [ ] Confira em *Settings* de cada serviço que o Auto-Deploy está desligado.
- [ ] Mudou uma variável depois? Ela só vale no próximo **deploy**; *Restart service* reaproveita as variáveis do deploy anterior.
- [ ] Em *Settings → Deploy Hook* de cada serviço, copie a URL do hook. Ela é segredo: quem a tem publica o serviço.
- [ ] *Account Settings → API Keys*: crie a chave usada no rollback automático (ADR-45). Anote também o id do serviço de produção (`srv-...`, na URL do painel).

### 5. Vercel

- [ ] *Add New → Project*, importe o repositório com **Root Directory** `apps/web`. As URLs de preview têm a forma `https://<prefixo>-<hash de 9 caracteres>-<escopo>.vercel.app`. O prefixo **não** é necessariamente o nome do projeto: no `rpgroup-web`, a Vercel usa `rpgroup`. Abra um preview de verdade e copie o prefixo e o slug do escopo para `VERCEL_PREVIEW_PROJECT` e `VERCEL_PREVIEW_SCOPE` do staging no Render.
- [ ] *Settings → Environment Variables*:
  - **Production:** `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` do `rpgroup-prod`; `VITE_API_URL` = URL do `rpgroup-api`;
  - **Preview:** os mesmos nomes, com os valores do staging.
- [ ] *Settings → Deployment Protection*: Vercel Authentication ligada nos previews.
- [ ] *Settings → Git → Deploy Hooks*: crie um hook para o branch `main`. A URL é segredo. Conferido no primeiro deploy: o hook publica mesmo com o deploy automático da `main` desligado em `vercel.json`.

### 6. GitHub Environments

Em *Settings → Environments*, crie `staging` e `production`. Em `production`, restrinja *Deployment branches* à `main`. Os nomes abaixo são os que o workflow de deploy vai usar.

| Nome | Tipo | staging | production |
| --- | --- | --- | --- |
| `SUPABASE_DB_URL` | segredo | session pooler do `rpgroup-staging` | session pooler do `rpgroup-prod` |
| `RENDER_DEPLOY_HOOK_URL` | segredo | hook do `rpgroup-api-staging` | hook do `rpgroup-api` |
| `RENDER_API_KEY` | segredo | — | chave do Render |
| `RENDER_SERVICE_ID` | variável | — | id do `rpgroup-api` |
| `VERCEL_DEPLOY_HOOK_URL` | segredo | — | hook da `main` |
| `API_URL` | variável | URL do `rpgroup-api-staging` | URL do `rpgroup-api` |
| `WEB_ORIGIN` | variável | `http://localhost:5173` | URL de produção da Vercel |

## Deploy

Todo merge na `main` passa pelo CI e, depois, pelo workflow `.github/workflows/deploy.yml`, sempre com o commit que o CI testou. Se a `main` andou enquanto o CI rodava, aquele deploy é pulado e o do commit mais novo segue. Detalhes no ADR-45.

| Job | Passos |
| --- | --- |
| Staging | confere o banco → migrações → API (hook do Render com `ref=<sha>`) → smoke test da API |
| Produção | confere o banco → migrações → anota o deploy atual da API → API → smoke test da API → frontend (hook da Vercel) → smoke test completo |

- **Conferir o banco** (`scripts/check-db-url.ts`): falha se o `SUPABASE_DB_URL` não for o session pooler do projeto daquele ambiente. O ref esperado está escrito no workflow, não em variável do GitHub, para pegar segredos trocados entre ambientes.
- **Smoke test da API falhou em produção:** o workflow volta a API para o deploy anotado (`scripts/render-rollback.ts`), roda o smoke test esperando o commit anterior e para. O frontend não é publicado. O job fica vermelho mesmo com o rollback certo, para chamar atenção.
- **Falhou no staging:** produção não roda. O staging fica na versão nova ou no meio do caminho; corrija com um novo merge.
- **Smoke test completo falhou por commit diferente:** a `main` andou durante o deploy e a Vercel publicou o commit mais novo. O próximo deploy acerta.
- Só roda para pushes na `main` deste repositório; um PR, mesmo de fork com branch chamado `main`, não publica nada.

**Custo zero.** Tudo roda nos planos gratuitos: o GitHub Actions é gratuito em repositório público; cada deploy usa alguns minutos de build do Render (o plano gratuito dá 500 por mês) e acorda os serviços, que dormem de novo depois de 15 minutos sem uso (750 horas de instância por mês, somando os dois).

Para rodar o smoke test à mão contra um ambiente:

```sh
SMOKE_API_URL=https://... SMOKE_ALLOWED_ORIGIN=https://... SMOKE_EXPECTED_COMMIT=<sha completo> \
SMOKE_WEB_URL=https://... npm run smoke
```

## Rollback

### API (Render)

1. Painel do serviço → *Deploys*. Cada deploy antigo tem um link **Rollback**; escolha o do commit para onde voltar.
2. A tela *Confirm Rollback* avisa se alguma configuração (variáveis de ambiente, por exemplo) mudou desde aquele deploy, porque o rollback volta também essa configuração. Confira e clique em **Rollback to this deploy**.
3. O Render reaproveita o build daquele deploy, sem buildar de novo. Em *Events* aparece "Rollback to dep-…" e, segundos depois, "Deploy live".
4. Confira com o smoke test, esperando o commit antigo (sem `SMOKE_WEB_URL` se o frontend ficou na versão nova):

   ```sh
   SMOKE_API_URL=https://rpgroup-api.onrender.com SMOKE_ALLOWED_ORIGIN=https://rpgroup-web.vercel.app    SMOKE_EXPECTED_COMMIT=<sha completo do commit antigo> npm run smoke
   ```

5. Para voltar à versão nova, faça o mesmo com o deploy dela (*Rollback* também serve para avançar), ou deixe o próximo merge publicar.

**Observado no treino (passo 6 da Fase 1, 2026-12-05), em produção, sem mudança de código da API entre as versões:**

| Ação | Do clique ao `/health` com o commit esperado | Smoke test |
| --- | --- | --- |
| Rollback de `67a044f` para `cb75907` | ~16 s | ok (API) |
| Volta para `67a044f` | ~16 s | ok (API e frontend) |

- O Auto-Deploy continuou desligado depois dos dois rollbacks (a documentação do Render diz que o rollback pelo painel o desliga; aqui ele já estava desligado).
- Nenhuma configuração tinha mudado entre os deploys, e a tela de confirmação disse isso.
- O serviço estava acordado. Dormindo (plano gratuito), o primeiro acesso depois do rollback leva até um minuto a mais.

### Automático

Em produção, o workflow de deploy faz o rollback da API sozinho quando o smoke test da API falha, pela API do Render (`scripts/render-rollback.ts`), e confere com o smoke test esperando o commit anterior (veja Deploy).

### Frontend (Vercel)

Painel da Vercel → *Deployments* → deploy anterior de produção → *Instant Rollback*. Ainda não exercitado.

### Banco

Migrações não são desfeitas. Corrija com uma migração nova (CLAUDE.md). Por isso toda migração precisa funcionar com o código anterior (expand/contract), e o rollback do código continua seguro.
