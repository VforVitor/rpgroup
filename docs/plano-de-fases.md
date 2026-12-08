# Plano de fases — Assistente de RPG de mesa

Este plano organiza a construção em fases. Cada fase entrega algo utilizável ou verificável, tem critérios de aceite observáveis e termina com uma checagem de entendimento.

O código é escrito com o Claude Code. Por isso, cada fase segue o mesmo ciclo:

1. **Antes:** estudar os conceitos da fase e revisar os critérios de aceite.
2. **Durante:** o Claude Code implementa em passos pequenos, sempre mostrando o plano antes de executar.
3. **Depois:** explicar o que foi gerado, responder às perguntas de entendimento e quebrar algo de propósito, prevendo o resultado antes de rodar.

Uma fase só termina quando os critérios de aceite **e** as perguntas de entendimento estão cumpridos. Código que funciona, mas que eu não sei explicar, não conta como pronto.

As fases futuras são detalhadas quando chegar a vez delas. Detalhar agora seria planejar com base em suposições.

---

## Fase 0 — Fundação do repositório

**Objetivo:** repositório organizado, com o contexto que o Claude Code precisa e o banco rodando localmente.

**Estudar:** npm workspaces; Supabase CLI e desenvolvimento local.

**Critérios de aceite:**

- [ ] `package.json` da raiz privado, com workspaces em `apps/*`.
- [ ] `.nvmrc` com a versão LTS atual do Node.
- [ ] Pasta `supabase/` criada pela CLI, e `supabase start` sobe o ambiente local sem erro.
- [ ] `.gitignore` cobre `node_modules`, arquivos `.env` e os arquivos locais do Supabase.
- [ ] `docs/` com visão do produto, arquitetura, plano de fases, glossário e o registro de decisões em `docs/adr/`.
- [ ] `CLAUDE.md` na raiz.
- [ ] `git status` antes do primeiro commit não mostra segredos nem `node_modules`.

**Entendimento:** explicar o que cada serviço que o `supabase start` subiu faz, e qual chave mostrada no terminal ignora o RLS.

---

## Fase 1 — Banco, permissões e pipeline

**Objetivo:** o modelo de dados central com RLS testado, e um pipeline que bloqueia erros e publica sozinho.

**Estudar (prioridade 1 do plano de estudo):** chaves e JWT no Supabase; políticas de RLS; `security invoker` e `security definer`; migrações e seed; pgTAP; GitHub Actions (`needs`, `concurrency`, `environments`, cache); branch protection; expand/contract e rollback.

**Escopo:** tabelas de identidade, campanhas, membros e sessões; esqueleto do backend (Hono) com uma rota de health check e verificação do JWT; esqueleto do frontend (React com Vite) com login.

**Critérios de aceite:**

- [x] Migrações em `supabase/migrations/`, uma mudança por arquivo.
- [x] O reset do banco local aplica todas as migrações e o seed a partir do zero, sem erro.
- [x] Todas as tabelas com dados de usuário têm RLS habilitado, verificado por teste pgTAP.
- [x] Testes pgTAP cobrem a matriz de permissões das tabelas desta fase e o isolamento entre campanhas.
- [x] Os testes de permissão usam usuários de teste com JWT, nunca a `service_role`.
- [x] O CI de cada PR roda, em paralelo: lint, checagem de tipos, testes unitários e auditoria de dependências (bloqueando só severidade alta ou crítica).
- [x] O CI sobe o Supabase local, aplica as migrações do zero e roda os testes pgTAP.
- [x] O CI falha se um PR alterar uma migração que já existe na `main`.
- [x] Branch protection na `main` exige que todas as verificações passem.
- [x] Cada PR ganha um preview do frontend na Vercel, apontando para o staging (ADR-41).
- [x] O merge na `main` aplica as migrações no banco, publica o backend no Render e o frontend na Vercel, e roda um smoke test.
- [x] Um teste quebrado e um erro de tipo, introduzidos de propósito, bloqueiam o PR.
- [x] Um rollback do backend foi feito de propósito e os passos estão documentados.
- [ ] MFA ativo no GitHub, na Vercel, no Render e no Supabase.

**Entendimento:**

- Explicar por que um teste de permissão feito com a `service_role` passaria sempre.
- Prever o que acontece se uma migração já aplicada for editada, e qual verificação do CI impede isso.
- Explicar por que as migrações rodam antes do deploy do código.

---

## Fase 2 — Livro do sistema e busca direta

**Objetivo:** o primeiro valor real na mesa, **sem nenhum LLM**: consultar qualquer técnica, aptidão ou regra pelo nome e receber o texto exato do livro.

**Estudar:** busca textual do Postgres (`tsvector`, configuração `portuguese`, índice GIN); extração de texto de PDF; expressões regulares; upsert e idempotência.

**Escopo:** módulo do Naruto Shinobi no Sho (schemas das entradas e regra de custo de chakra); script de ingestão do Livro Básico; busca direta no backend e na interface; criação de campanhas na interface, porque o RLS só mostra o livro de um sistema a quem participa de uma campanha dele; convite de jogadores por código (ADR-50); tabelas de personagens e técnicas; conversão única das fichas existentes; validação da ficha por código.

**Critérios de aceite:**

- [x] O script lê os limites das entradas pelos marcadores do PDF e extrai cada coluna separadamente.
- [x] Cada entrada é validada pelo schema do seu tipo; as inválidas vão para um relatório, não para o banco.
- [x] Rodar o script duas vezes não duplica nenhuma entrada.
- [x] Entradas cuja descrição menciona chakra aparecem num relatório de revisão manual.
- [x] Um conjunto de entradas conferidas à mão contra o livro serve de teste de regressão do script.
- [x] Um usuário cria uma campanha pela interface e vira o mestre dela; a tela lista as campanhas dele com o papel em cada uma.
- [ ] Buscar por um nome (por exemplo, "Lâmina de Raios") devolve a entrada com o texto e a página do livro.
- [ ] Buscar pelo nome personalizado de uma técnica de um personagem (por exemplo, "Kaminari Dama") devolve a definição do livro.
- [x] O custo de chakra é calculado pela regra geral, e as exceções guardam o valor próprio.
- [x] A validação da ficha recalcula vitalidade, chakra e os valores derivados e aponta divergências, incluindo os modificadores de aptidões como a Acuidade.
- [ ] As fichas da mesa estão no sistema, validadas pelo schema.

**Entendimento:**

- Explicar por que a extração do livro não precisou de LLM.
- Explicar o que torna o script idempotente e por que isso importa.
- Mostrar um caso em que a validação da ficha encontrou (ou encontraria) um erro.

**Marco:** esta fase já pode ser usada numa sessão real. Vale levar para a mesa e anotar o que funcionou e o que faltou.

---

## Fase 3 — Sessões, extração e decisões do mestre

**Objetivo:** a mesa registra cada sessão a partir das anotações de quem anotou, e os jogadores chegam à próxima sabendo onde a história parou.

**Depende de:** alguém da mesa (mestre ou jogador) anotar as sessões em texto digital. Respostas do questionário em `docs/questionario-mestre.md`: o mestre quase não anota e lembra de cabeça; os jogadores às vezes anotam; as decisões de regra são raras; o jogador mantém a própria ficha; os pontos de fim de sessão variam e o mestre decide.

**Estudar:** saída estruturada com a API do provedor de LLM; validação de saída de LLM com Zod; padrão seguro; prompt injection indireto.

**Escopo:** anotações de sessão enviadas por qualquer membro (ADR-53); extração de eventos e resumo, disparada pelo mestre; fila de aprovação do mestre; mudanças de ficha aplicadas pelo jogador, com histórico (ADR-54); pontos de fim de sessão, incluindo os de poder; decisões do mestre cadastradas à mão e exibidas na busca direta.

**Critérios de aceite** (rascunho; ajustes conforme o resto do questionário):

*Banco*

- [ ] As tabelas `campaign_documents`, `session_events`, `event_participants`, `session_summaries`, `campaign_rulings` e `character_changes` existem como na arquitetura, com chaves compostas (ADR-42), RLS segundo a matriz de permissões e testes pgTAP, incluindo o isolamento entre campanhas.

*Anotações e extração*

- [x] Qualquer membro envia as anotações de uma sessão. A anotação de um jogador fica visível só para ele e para o mestre (ADR-53).
- [x] O mestre escolhe uma anotação e pede a extração (ADR-52), que roda com o JWT dele e propõe eventos, com os participantes ligados aos personagens da campanha, e um resumo da sessão. Toda saída passa pelo schema antes de ser gravada; uma saída inválida não grava nada.
- [x] Tudo o que a extração propõe nasce `proposed`, e os eventos nascem `gm_only` (ADR-33). Nenhuma proposta aparece para os jogadores antes da aprovação.
- [x] Um participante citado que não corresponde a nenhum personagem aparece para o mestre como sugestão de NPC e nunca é criado sozinho.
- [ ] Anotações com instruções escondidas (prompt injection indireto) não mudam a visibilidade nem o status das propostas e não criam nada fora delas; testes com anotações hostis, inclusive enviadas por um jogador.
- [x] Se o provedor falhar (fora do ar ou no limite do plano gratuito), a anotação não se perde e o mestre pode tentar de novo. O sistema não repete a chamada sozinho.
- [x] Os logs registram ids, tokens e duração da chamada, nunca o conteúdo das anotações.

*Fila de aprovação*

- [x] O mestre revisa cada proposta: edita, aprova ou descarta, e escolhe a visibilidade de cada evento. Ele vê de quem veio cada anotação.
- [x] Os jogadores veem o resumo aprovado e os eventos aprovados e públicos de cada sessão, para chegar à próxima sabendo onde a história parou.

*Fichas*

- [x] O jogador aplica mudanças na ficha e nas técnicas do próprio personagem, sem esperar o mestre (ADR-54). O módulo do sistema valida, e uma regra de criação quebrada bloqueia (ADR-51). A mudança e o registro no histórico acontecem na mesma transação.
- [x] Os pontos de fim de sessão (de atributo, de perícia e de poder, na quantidade que o mestre decidir) ficam registrados com a sessão e o motivo, e a validação passa a contar os pontos de poder concedidos.
- [x] Cada personagem tem o histórico das mudanças: quem mudou, quando, em qual sessão, o motivo e o que mudou. O mestre vê o histórico de todos e desfaz com uma mudança de correção.

*Decisões do mestre*

- [ ] O mestre cadastra à mão uma decisão de regra, ligada à entrada do livro quando houver. Uma decisão ligada a uma entrada aparece junto dela na busca direta, em destaque e com precedência sobre o texto do livro (ADR-35).

*Avaliação*

- [ ] Um conjunto pequeno de anotações reais da mesa, rotuladas à mão, mede a extração (eventos, participantes e resumo). O resultado diz se o modelo do ADR-52 basta ou se a decisão precisa ser revista.

**Entendimento:**

- Explicar por que a fila de aprovação é a defesa contra prompt injection nas anotações, e por que o modelo não é uma fronteira de segurança.
- Explicar por que eventos nascem ocultos e decisões nascem públicas.
- Explicar por que a saída passa pelo Zod mesmo com a saída estruturada estrita do provedor.
- Explicar por que as mudanças de ficha feitas pelo jogador valem sem aprovação, mas as propostas do LLM não.

---

## Fase 4 — Evals e assistente

**Objetivo:** responder às perguntas abertas (interação entre regras, história) com qualidade medida.

**Ordem dentro da fase:**

1. Montar o conjunto de avaliação a partir das dúvidas reais registradas nas sessões.
2. Construir o assistente com as ferramentas estruturadas primeiro e a busca semântica depois.
3. Medir recuperação, escolha de ferramenta, fidelidade e uso das decisões do mestre.
4. Colocar um subconjunto dos evals no CI.

**Decisão a tomar no início:** provedor de embeddings (com bom desempenho em português). O de LLM já foi decidido na Fase 3 (ADR-52).

**Critérios de aceite:** a detalhar no início da fase.

---

## Fase 5 — Recuperação guiada por métricas

**Objetivo:** melhorar o assistente só onde os evals mostrarem necessidade.

**Hipótese a testar:** para perguntas sobre interação entre regras, enviar a seção inteira do livro pode superar chunks soltos.

Outras opções (busca híbrida, reranking, filtros por metadados) entram só se os evals justificarem.

---

## Fase 6 — Experimento de fine-tuning

**Objetivo:** comparar um modelo grande com prompt e um modelo pequeno com fine-tuning no parser de ações do jogador, em qualidade, custo e latência. "Não compensou" é um resultado válido.

---

## Fase 7 — Case study

**Objetivo:** documentar o projeto no formato Problema → Contexto → Restrições → Decisões → Implementação → Desafios → Soluções → Resultado → Lições, com os números dos evals, em português e em inglês.
