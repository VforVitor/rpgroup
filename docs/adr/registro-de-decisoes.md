# Assistente de RPG — Registro de decisões

28/09/2026 · Vitor

## Contexto

Este documento registra as decisões de arquitetura do assistente de RPG de mesa: um sistema pessoal que ajuda mestre e jogadores com consulta de regras, histórico da campanha e ações de personagem.

O projeto é pessoal e de estudo. Ele serve para aprender RAG, agentes, evals, fine-tuning e continuous deployment num tema que motiva a continuar. Por ser pessoal, usa livremente material da campanha e de livros de RPG.

Cada decisão segue o formato de ADR (Architecture Decision Record, ou Registro de Decisão de Arquitetura): o que foi decidido, por quê, qual alternativa foi descartada e qual é o custo aceito. O objetivo é que, daqui a meses, dê para entender o motivo de cada escolha sem depender de memória.

Status possíveis: **Aceita** (vale hoje), **Adiada** (boa ideia, fora do MVP), **Substituída** (trocada por outra decisão, que deve ser citada).

Siglas e termos técnicos estão em `docs/glossario.md`.

## Decisões de escopo

### ADR-01 — Tema: assistente de RPG de mesa

**Status:** Aceita

**Decisão:** o projeto é um assistente de RPG de mesa, e não um assistente de regras de negócio de código legado.

**Motivo:** um tema de interesse pessoal aumenta a chance de terminar o projeto. O problema técnico central continua relevante: fazer um LLM operar dentro de regras determinísticas e de um estado consistente sem conseguir corrompê-los.

**Alternativa descartada:** assistente sobre um sistema COBOL legado, mais alinhado ao histórico profissional, porém menos motivador.

**Custo aceito:** o tema pode parecer hobby para recrutadores. Se virar portfólio, a apresentação precisa destacar o problema de engenharia, não o tema.

### ADR-02 — Projeto pessoal, com fontes livres

**Status:** Aceita

**Decisão:** o projeto é privado e usa livremente material da campanha e de livros de RPG.

**Motivo:** liberdade de referências e fontes.

**Custo aceito:** não serve como portfólio público enquanto usar material protegido. Mitigação: a ingestão fica desacoplada da fonte, para que um corpus aberto (como o SRD de D&D) possa substituir o atual numa versão pública.

### ADR-03 — Dois papéis: mestre e jogador

**Status:** Aceita

**Decisão:** o sistema pode ser usado como mestre ou como jogador, com acessos diferentes.

**Motivo:** reflete como a mesa funciona e cria o problema de RAG com controle de acesso.

**Histórico:** chegou a ser removida para simplificar o escopo e depois foi restaurada.

### ADR-04 — Sem rolagem de dados no sistema

**Status:** Aceita

**Decisão:** os dados são rolados fisicamente na mesa. O resultado entra no sistema como input do usuário.

**Motivo:** rolar no app não agrega nada à mesa. Como benefício extra, os testes simplesmente fornecem os resultados.

### ADR-05 — Fine-tuning como experimento delimitado

**Status:** Aceita

**Decisão:** fine-tuning entra apenas num parser que transforma ações do jogador, em texto livre, numa estrutura validada por schema.

**Motivo:** é uma tarefa estreita, frequente e mensurável campo a campo. Isso permite comparar de forma justa um modelo grande com prompt e um modelo pequeno treinado, em qualidade, custo e latência.

**Regra:** o conjunto de teste é escrito à mão, nunca gerado pelo mesmo processo que gera os dados de treino. O resultado "fine-tuning não compensou" é válido.

## Modelo de dados

### ADR-06 — Papel por campanha, não por usuário

**Status:** Aceita

**Decisão:** o papel (mestre ou jogador) fica na tabela `campaign_members`, que liga usuário e campanha.

**Motivo:** a mesma pessoa pode ser mestre de uma campanha e jogador em outra.

**Alternativa descartada:** um campo de papel no usuário, ou uma lista de campanhas embutida nele. Nenhuma das duas guarda o papel em cada campanha.

### ADR-07 — Dois corpora em tabelas separadas

**Status:** Aceita. Refinada pelo ADR-24.

**Decisão:** regras ficam em `rule_chunks`, ligadas ao sistema de regras. Narrativa fica em `campaign_chunks`, ligada à campanha e com visibilidade.

**Motivo:** regras são estáveis, sem segredos e têm resposta correta. Narrativa é cronológica, muda a cada sessão e tem segredos. Chunking, metadados e permissões são diferentes.

**Alternativa descartada:** uma tabela única com colunas opcionais, o que complicaria as políticas de RLS.

**Custo aceito:** duas buscas cujos resultados precisam ser combinados. O agente usa duas ferramentas separadas (`buscar_regras` e `buscar_campanha`) e escolhe qual chamar.

### ADR-08 — Visibilidade desnormalizada no chunk

**Status:** Aceita, sujeita a medição

**Decisão:** a visibilidade (`public` ou `gm_only`) é definida no documento e copiada para cada um dos seus chunks.

**Motivo:** o filtro de visibilidade precisa ser barato junto da busca vetorial.

**Alternativa descartada:** o chunk herdar a visibilidade do documento por join na política de RLS. É mais consistente e pode ser suficiente num volume pequeno.

**Custo aceito:** ao revelar um documento, o documento e todos os seus chunks precisam ser atualizados na mesma transação. Revisar esta decisão depois de medir a performance da versão com join.

### ADR-09 — Granularidade da visibilidade é o documento

**Status:** Aceita

**Decisão:** não existe visibilidade por trecho de chunk. Se um documento mistura conteúdo público e secreto, o mestre divide em dois documentos.

**Motivo:** liberar parte de um chunk complicaria muito o modelo para um ganho pequeno.

### ADR-10 — Ficha de personagem em jsonb

**Status:** Aceita

**Decisão:** a ficha é guardada como `jsonb`, seguindo o schema de ficha já existente.

**Motivo:** o formato da ficha depende do sistema de regras e muda com ele. Uma coluna por atributo seria rígida.

**Custo aceito:** o banco não valida a estrutura; a validação fica na aplicação (por exemplo, com Zod). A ficha só muda por meio de uma ação proposta e aprovada, registrada em `action_proposals`, o que também serve como histórico de auditoria.

### ADR-11 — Modelo de embedding registrado em cada chunk

**Status:** Aceita

**Decisão:** cada chunk guarda o nome do modelo que gerou seu embedding (`embedding_model`).

**Motivo:** vetores de modelos diferentes não são comparáveis. A coluna permite migrar de modelo aos poucos sem misturar vetores incompatíveis na mesma busca.

## Segurança e fluxo de busca

### ADR-12 — Autorização no banco, antes da recuperação

**Status:** Aceita

**Decisão:** o controle de acesso é feito por políticas de RLS no Postgres. Um chunk que o usuário não pode ver nunca sai do banco e nunca chega ao modelo.

**Motivo:** o modelo não é uma fronteira de segurança. Autorização precisa ser determinística e acontecer antes de o dado chegar ao LLM.

**Alternativa descartada:** o modelo recebe todo o conteúdo e um segundo passo avalia se a resposta revela algo não jogado. Foi descartada por quatro razões: o julgamento é probabilístico, o vazamento pode ser indireto, a mensagem de bloqueio revela que existe um segredo, e o modelo pode ser manipulado.

### ADR-13 — Busca sempre com o JWT do usuário

**Status:** Aceita

**Decisão:** toda busca feita em nome de um usuário usa um cliente de banco autenticado com o JWT desse usuário. A chave `service_role` fica restrita a jobs internos de ingestão e indexação.

**Motivo:** a `service_role` ignora o RLS. Uma busca feita com ela devolveria chunks `gm_only` e de outras campanhas, sem nenhum erro visível.

### ADR-14 — Funções de busca como security invoker

**Status:** Aceita

**Decisão:** funções SQL de busca vetorial são declaradas `security invoker`.

**Motivo:** uma função `security definer` roda com as permissões de quem a criou e ignora o RLS de quem a chama.

### ADR-15 — Filtros da aplicação só restringem

**Status:** Aceita

**Decisão:** filtros aplicados pelo código podem reduzir o que o RLS permite, nunca ampliar. Exemplo: o modo "ver como jogador" do mestre adiciona o filtro `visibility = 'public'`.

**Motivo:** o RLS define o limite máximo. Se um filtro da aplicação falhar, o pior caso é o usuário ver o próprio conteúdo.

### ADR-16 — Resposta neutra quando não há resultado

**Status:** Aceita

**Decisão:** quando nada relevante é encontrado, a resposta é idêntica para "não existe" e para "existe, mas é secreto". Resultados acima de um limite de distância são descartados; o limite é definido pelos evals.

**Motivo:** respostas diferentes criariam um canal lateral, permitindo ao jogador mapear onde estão os segredos.

### ADR-17 — Respostas parciais usam só o conteúdo público

**Status:** Aceita

**Decisão:** se a resposta está parcialmente em conteúdo público e parcialmente em secreto, o agente responde apenas com o público.

**Motivo:** a personagem só sabe o que foi revelado. O risco principal é o modelo inventar a parte que falta, mitigado por instruções de responder só com o contexto, citações validadas e evals de fidelidade com contexto incompleto.

**Alternativa descartada:** o agente pedir ao mestre acesso à parte secreta. O agente não sabe que ela existe, e o pedido revelaria ao jogador que há algo escondido.

### ADR-18 — Citações validadas pelo código

**Status:** Aceita

**Decisão:** o modelo devolve a resposta e os ids dos chunks usados. O código confere se cada id está entre os que a busca retornou; citação inventada é tratada como falha.

**Motivo:** o modelo propõe, o código valida. É uma checagem barata contra alucinação de fonte.

### ADR-19 — Separação de conversas e logs sem conteúdo sensível

**Status:** Aceita

**Decisão:** cada conversa pertence a um usuário numa campanha. Os logs registram ids de chunks, distâncias, ferramenta escolhida, tokens e latência, mas não o conteúdo completo dos chunks do mestre. Qualquer cache de respostas inclui o escopo de permissão na chave.

**Motivo:** histórico, cache e logs são caminhos de vazamento que o RLS da busca não cobre.

## Estrutura e recuperação de dados

### ADR-20 — Monorepo com npm workspaces

**Status:** Aceita

**Decisão:** um único repositório com todas as partes do sistema, organizado com npm workspaces. O banco fica em `supabase/`, as aplicações em `apps/` e a documentação em `docs/`.

**Motivo:** backend e frontend vão compartilhar código, como os schemas de validação, que precisam ser idênticos dos dois lados. Um repositório também mantém um único pipeline de CI.

**Alternativas descartadas:** repositórios separados, que exigiriam publicar ou copiar o código compartilhado; ferramentas de monorepo como Nx ou Turborepo, que resolvem problemas de repositórios grandes que este projeto não tem.

### ADR-21 — Relações de personagem como eventos estruturados

**Status:** Aceita

**Decisão:** as interações de um personagem com NPCs e outros jogadores são registradas como eventos estruturados (participantes, descrição, sessão) e consultadas por SQL.

**Motivo:** a pergunta "com quem este personagem interagiu?" tem formato previsível. Uma consulta estruturada é exata, rápida e barata.

**Alternativa descartada:** busca semântica sobre as anotações das sessões, que seria menos precisa para uma pergunta com formato conhecido.

### ADR-22 — Eventos e resumo extraídos das anotações, com aprovação do mestre

**Status:** Aceita. Atualizada pelo ADR-53: as anotações podem vir de qualquer membro, e o mestre escolhe quais passam pela extração

**Decisão:** o mestre escreve ou cola as anotações da sessão. O LLM extrai os eventos e gera um resumo da sessão. O mestre revisa e aprova antes de qualquer registro. A edição manual continua disponível.

**Motivo:** registrar cada evento à mão tende a ser abandonado depois de poucas sessões. Transformar texto livre em dados estruturados é um uso de IA bem justificado, e a aprovação humana impede que erros de extração virem registro.

**Custo aceito:** uma chamada de LLM por sessão registrada e o tempo de revisão do mestre. O resumo é gerado uma vez, no registro, e não a cada consulta.

### ADR-23 — Sessão como entidade

**Status:** Aceita

**Decisão:** o modelo de dados tem uma tabela de sessões. Documentos, eventos, resumos e mudanças de ficha ficam ligados a uma sessão específica.

**Motivo:** vários casos de uso dependem de saber o que aconteceu em cada sessão: o resumo das últimas sessões, as mudanças no personagem por sessão e o histórico de interações.

### ADR-24 — Três camadas: base determinística, IA na entrada, IA na consulta só para perguntas abertas

**Status:** Aceita. Refina o ADR-07; refinada pelo ADR-28.

**Decisão:** as regras do livro são guardadas como entradas estruturadas (cada magia, criatura, classe e condição é um registro com nome, tipo e texto), e os chunks para busca semântica são derivados delas. Consultas por nome e por filtros usam a busca textual do Postgres, sem LLM. O LLM é usado na entrada dos dados (anotações de sessão e extração do livro) e, na consulta, apenas para perguntas abertas: interação entre regras, perguntas sobre a história e perguntas que cruzam fontes.

**Motivo:** a maior parte das consultas aponta para uma entrada específica ou um filtro. Para elas, a busca direta é instantânea, exata e barata, enquanto um LLM seria mais lento e poderia parafrasear errado. A IA fica onde agrega de verdade.

**Alternativa descartada:** usar RAG para todas as consultas.

### ADR-25 — Ferramentas do agente com consultas fixas, sem text-to-SQL

**Status:** Aceita

**Decisão:** o agente acessa dados estruturados por ferramentas com consultas fixas e parâmetros, como `listar_interacoes(personagem, campanha, sessao?)`. O LLM escolhe a ferramenta e preenche os parâmetros, e o código valida os parâmetros por schema antes de executar.

**Motivo:** segurança (o modelo não monta consultas livremente no banco), confiabilidade (evita consultas válidas mas com a lógica errada) e testabilidade (uma consulta fixa é testada uma vez).

**Alternativa descartada:** text-to-SQL, em que o LLM gera a consulta completa. Faz sentido quando as perguntas são imprevisíveis demais para ferramentas fixas, o que não é o caso aqui.

## Primeiro sistema, ingestão e fichas

### ADR-26 — Primeiro sistema: Naruto Shinobi no Sho

**Status:** Aceita

**Decisão:** o MVP implementa um único sistema de regras, o Naruto Shinobi no Sho. O modelo de dados continua preparado para vários sistemas; tudo o que é específico de um sistema (schemas das entradas, schema e validação da ficha, cálculos, prompts, idioma) fica num módulo próprio.

**Motivo:** é o sistema da campanha que o grupo está começando, o que garante usuários, sessões e dúvidas reais para validar o produto e montar os evals. Os livros são PDFs com texto selecionável, em português, sem necessidade de OCR.

**Alternativa descartada:** começar pelo D&D 5e, cujo conteúdo aberto já existe em formato estruturado. Eliminaria a extração, mas deixaria o MVP sem validação real.

**Regra de três:** o módulo não é projetado para ser genérico agora. Ele será refatorado quando o segundo sistema entrar, com base no que os dois casos concretos mostrarem.

### ADR-27 — Idioma da busca textual por sistema de regras

**Status:** Aceita

**Decisão:** o idioma da busca textual do Postgres é definido no sistema de regras e copiado para cada entrada, em vez de fixo no schema.

**Motivo:** os próximos sistemas podem ter livros em outros idiomas. Um idioma fixo faria a busca tratar mal as variações de palavras desses livros.

### ADR-28 — Ingestão do livro determinística, com o LLM como plano B

**Status:** Aceita. Refina o ADR-24.

**Decisão:** as entradas do livro são extraídas por código: os limites vêm dos marcadores internos do PDF, cada página é cortada em duas colunas e os campos são lidos por expressões regulares no padrão "Rótulo: valor". O LLM só é usado em partes irregulares, com a mesma validação por schema. A gravação é idempotente, por upsert com a chave (sistema de regras, caminho no sumário).

**Motivo:** o spike no Livro Básico mostrou estrutura explícita suficiente (658 marcadores até cada efeito e campos padronizados). Código é exato, barato e testável; um LLM seria mais lento, mais caro e poderia errar em silêncio.

**Alternativa descartada:** o LLM extrair todas as entradas, como previa o ADR-24.

**Custo aceito:** tabelas e evoluções descritas no meio do texto podem exigir tratamento específico. O Livro de Hijutsus, com menos marcadores, exige detecção dos títulos das técnicas no texto.

### ADR-29 — Custo de chakra calculado

**Status:** Aceita

**Decisão:** o custo de chakra não é um campo fixo das entradas. O módulo do sistema calcula o custo pela regra geral (igual ao nível usado do poder, Livro Básico p. 86), e só as entradas com exceção guardam um custo próprio. Entradas cuja descrição menciona chakra são marcadas para revisão manual durante a ingestão.

**Motivo:** o livro define a regra geral e registra exceções no texto livre das descrições, incluindo técnicas sem custo. A extração determinística não identifica essas exceções sozinha.

### ADR-30 — Definição do livro separada da técnica do personagem

**Status:** Aceita

**Decisão:** a tabela `character_techniques` liga cada personagem às definições do livro que ele conhece, com o nome personalizado, o nível do poder usado e observações.

**Motivo:** os jogadores dão nomes próprios às técnicas ("Kaminari Dama" é o efeito Canhão do Raiton). Sem essa ligação, uma consulta pelo nome personalizado não encontraria nada no livro.

### ADR-31 — Ficha só com o estado atual; importação da planilha da mesa, sem importador de PDF

**Status:** Aceita. Atualizada em dezembro de 2026: a ficha pode ser importada da planilha Excel que a mesa usa (veja o fim desta decisão).

**Decisão:** a ficha guarda apenas o estado atual do personagem; o planejamento de evolução fica fora do sistema. As fichas existentes são convertidas uma única vez para o schema do módulo, sem um importador de PDF.

**Motivo:** misturar estado e planejamento faria o assistente tratar como adquirido algo que o jogador só planeja. Quanto ao importador: o PDF das fichas atuais não tem campos de formulário, os valores são separados dos rótulos na extração, e converter poucas fichas uma vez custa muito menos do que construir um importador robusto.

**Atualização (dezembro de 2026): importação da planilha Excel.** Para a mesa usar o app, escrever a ficha em JSON trava o jogador comum. A planilha que a mesa usa (o modelo "Ficha SnS", com as abas PRINCIPAL e PODERES E APTIDÕES) guarda cada valor numa célula fixa, então a ficha pode ser lida **por código, sem LLM**:

- O NC, os atributos, os valores base das Habilidades de Combate, os pontos de cada perícia e as aptidões vêm de células conhecidas. Antes de ler, os rótulos do modelo são conferidos; uma planilha de outro formato é recusada, em vez de virar uma ficha errada.
- As aptidões planejadas para outro NC ("NC 6 | …") ficam de fora: a ficha continua guardando só o estado atual. Os poderes e técnicas são texto livre na planilha e continuam escolhidos na busca do livro. Os pontos concedidos pelo mestre não estão na planilha e são informados na tela.
- O arquivo é lido **no navegador, por um leitor próprio** (um .xlsx é um zip com XML), sem dependência nova: ele não sai do aparelho, e só a ficha convertida vai para a API, que a valida como sempre. O jogador confere o relatório antes de salvar.
- O XML de dentro do arquivo também é lido por um leitor próprio (`xml.ts`), não pelo `DOMParser` do navegador: o arquivo vem do usuário, e assim ele nunca passa por um parser de HTML ou XML do navegador (alerta `js/xss-through-dom` do CodeQL). O leitor cobre só o que a planilha usa e recusa DOCTYPE, entidades desconhecidas e aninhamento fundo demais.
- **O PDF continua fora**, pelo motivo acima. Ler o PDF exigiria o LLM, com custo de cota e risco de valores errados; como quem tem o PDF quase sempre tem a planilha de origem, o ganho seria pequeno. Fica como alternativa se aparecer quem só tenha o PDF.

**Custo aceito:** a importação depende do modelo de planilha da mesa; se o modelo mudar, a conversão precisa ser ajustada (os rótulos conferidos avisam em vez de ler errado). A conversão foi conferida contra uma ficha real da mesa, só localmente: fichas reais não entram no repositório, e os testes usam planilhas sintéticas.

## Modelo e segurança

### ADR-32 — Resumo da sessão em tabela separada

**Status:** Aceita

**Decisão:** o resumo de cada sessão fica na tabela `session_summaries`, e não numa coluna da tabela de sessões.

**Motivo:** o RLS controla o acesso por linha, não por coluna. A sessão é visível para todos os membros, mas o resumo só pode ser visto pelos jogadores depois de aprovado. Dados com regras de visibilidade diferentes precisam ficar em linhas diferentes.

### ADR-33 — Eventos nascem ocultos e propostos

**Status:** Aceita

**Decisão:** eventos extraídos das anotações nascem com visibilidade `gm_only` e status `proposed`. O mestre decide o que aprovar e o que publicar.

**Motivo:** padrão seguro. A extração não sabe o que é segredo, e o mestre tende a aprovar muitos eventos de uma vez depois da sessão. Com esse padrão, um descuido esconde uma informação (inofensivo e corrigível) em vez de vazar um segredo (irreversível).

### ADR-34 — Assistente somente leitura no MVP

**Status:** Aceita

**Decisão:** as ferramentas do assistente só consultam. Mudanças de ficha, eventos e decisões passam pela interface, com aprovação.

**Motivo:** limita o estrago de um prompt injection: uma instrução maliciosa num documento não consegue alterar o sistema.

**Custo aceito:** o risco de respostas manipuladas e de vazamento pela interface continua e precisa de outras defesas (ADR-37).

### ADR-35 — Decisões do mestre por campanha, com precedência sobre o livro

**Status:** Aceita. Atualizações (dezembro de 2026): as decisões são raras na mesa e são cadastradas à mão pelo mestre; a extração das anotações não propõe decisões (ADR-53). A exibição, a edição e a visibilidade foram respondidas (veja o fim desta decisão)

**Decisão:** as decisões do mestre sobre regras ficam em `campaign_rulings`, ligadas à campanha e, quando existir, à entrada do livro a que se referem. Dentro da campanha, a decisão prevalece sobre o texto do livro, e a resposta cita as duas fontes. Decisões nascem públicas e podem ser propostas pela extração das anotações, sempre com aprovação do mestre.

**Motivo:** uma resposta que segue o livro contra uma decisão da mesa é tecnicamente correta e errada para aquela campanha, e isso destrói a confiança dos jogadores. A ligação direta com a entrada garante que a decisão seja encontrada sempre que a regra for consultada, sem depender da busca semântica. No grupo, as decisões valem só para a mesa em que foram tomadas.

**Pendente:** decisões que valem só para uma cena.

**Atualização (dezembro de 2026, respostas da mesa):** toda decisão é pública para os membros da campanha; o mestre só cadastra e apaga, sem editar; na busca, a decisão aparece em destaque, com o nome da campanha, e o texto do livro logo abaixo. Como as decisões são cadastradas à mão, não há proposta nem aprovação: a decisão vale assim que é gravada (arquitetura 3.6).

### ADR-36 — Jobs sem usuário consultam como cada destinatário

**Status:** Aceita

**Decisão:** um processo interno que precise ler dados para entregar a usuários (por exemplo, um resumo enviado por e-mail) executa as consultas assumindo a identidade de cada destinatário, para que o RLS se aplique.

**Motivo:** filtrar no código duplicaria as regras de permissão, que passariam a existir no RLS e no job. As duas cópias divergiriam com o tempo, e o job vazaria ou esconderia dados sem que ninguém percebesse.

**Alternativa descartada:** usar a `service_role` e filtrar no código.

### ADR-37 — Respostas do assistente não carregam conteúdo externo

**Status:** Aceita

**Decisão:** a interface exibe as respostas do assistente sem carregar imagens ou outros recursos de endereços externos.

**Motivo:** um texto injetado pode induzir o modelo a gerar uma imagem em Markdown cuja URL contém dados da conversa. Ao carregar a imagem, o navegador enviaria esses dados para um servidor externo, sem nenhuma ferramenta envolvida e sem nenhuma gravação no banco.

## Stack e hospedagem

### ADR-38 — Frontend em React com Vite

**Status:** Aceita

**Decisão:** o frontend é uma SPA (single page application, a aplicação que roda inteira no navegador) em React, com Vite como ferramenta de build, na pasta `apps/web` do monorepo. Ele consome o backend separado, que concentra o agente, a extração e a busca.

**Motivo:** a interface do projeto é modesta (busca, chat com streaming, formulários e filas de aprovação), e tanto Angular quanto React resolvem bem. A decisão foi de carreira e aprendizado:

- React domina as vagas de frontend e full-stack, principalmente em empresas que constroem produtos com IA, que são o alvo da busca de emprego.
- O posicionamento buscado é "full-stack TypeScript com foco em IA". O currículo já tem anos de evidência em Angular; um projeto sério em React mostra amplitude.
- O ecossistema de bibliotecas e exemplos para interfaces de IA é mais concentrado em React.
- O projeto serve também como prática para entrevistas de React.

**Alternativas descartadas:**

- **Angular:** é a especialidade do desenvolvedor e reduziria a carga de aprendizado, mas acrescentaria pouco ao currículo e tem um ecossistema menor para interfaces de IA.
- **Next.js:** renderização no servidor, Server Components e otimização para buscadores resolvem problemas de sites públicos, que uma aplicação privada atrás de login não tem. Com o backend separado, o Next.js ficaria subutilizado ou passaria a absorver lógica do backend, misturando camadas. Também tem curva de aprendizado própria e prende mais o projeto ao ecossistema da Vercel.

**Custo aceito:** carga dupla de aprendizado (React e IA ao mesmo tempo), mitigada pela experiência prévia com React e pela simplicidade da interface.

### ADR-39 — Backend em Hono, rodando em Node como servidor contínuo

**Status:** Aceita

**Decisão:** o backend usa o framework Hono, executado em Node como um servidor contínuo (não como função serverless), na pasta `apps/api` do monorepo.

**Motivo:**

- As duas necessidades centrais do backend são de primeira classe no Hono: streaming por SSE (Server-Sent Events) para as respostas do assistente e validação com Zod, com middleware oficial.
- O backend é pequeno (algumas rotas, o loop do agente e a verificação do JWT do Supabase); um ecossistema grande de plugins não faria diferença.
- O Hono usa as APIs de requisição e resposta dos padrões web, o mesmo modelo do `fetch`, conhecimento que vale em qualquer runtime.

**Por que servidor contínuo:** o loop do agente, com até cinco chamadas de ferramenta e a geração em streaming, pode levar dezenas de segundos. Funções serverless costumam ter limite de duração; um servidor contínuo elimina esse problema.

**Alternativas descartadas:**

- **Fastify:** mais maduro, mas o SSE depende de um plugin ainda em amadurecimento e a integração com Zod é mantida pela comunidade. Uma versão maior (v6) está em alfa.
- **NestJS:** estrutura pesada (módulos, injeção de dependência) para um backend pequeno.
- **Backend dentro do frontend (Next.js):** descartado no ADR-38.

**Custo aceito:** o Hono é mais novo e tem ecossistema menor. Necessidades pouco comuns podem não ter plugin pronto.

### ADR-40 — Hospedagem: frontend na Vercel, backend no Render

**Status:** Aceita

**Decisão:** o frontend (SPA estática) fica na Vercel. O backend fica no Render: plano gratuito durante o desenvolvimento e plano pago de entrada quando o sistema passar a ser usado nas sessões. O banco fica no Supabase.

**Motivo:**

- A Vercel oferece hospedagem estática gratuita e preview automático por Pull Request, e já é conhecida.
- O Render é simples de operar e já é conhecido. O plano gratuito desliga o serviço após um período sem uso e leva dezenas de segundos para acordar, o que é aceitável no desenvolvimento e inaceitável numa sessão mensal, quando o serviço estaria sempre desligado no início.

**Segurança — considerado o incidente da Vercel de abril de 2026**, que expôs variáveis de ambiente não marcadas como sensíveis a partir do comprometimento de uma ferramenta de terceiros com acesso OAuth:

- O frontend não guarda segredos. Suas únicas configurações (URL do backend, URL do Supabase e chave anon) já são públicas no bundle. Os segredos (chave do provedor de LLM e `service_role`) ficam só no backend, no Render.
- O risco que sobra é a publicação de um bundle alterado, capaz de capturar o JWT dos usuários. Ele existe em qualquer provedor, e é mitigado por:
  - MFA com app autenticador ou passkey no GitHub, na Vercel, no Render e no Supabase;
  - revisão das integrações OAuth de terceiros nessas contas e na conta Google;
  - deploy apenas a partir do repositório;
  - Deployment Protection nos previews;
  - Content Security Policy (CSP) restringindo para onde a página pode enviar dados.

**Alternativas descartadas:**

- **Frontend também no Render:** reduziria o número de contas e integrações, mas concentraria tudo num provedor, e os recursos de preview por PR para sites estáticos precisariam ser verificados. Troca marginal.
- **Railway e Fly.io para o backend:** custos próximos ou menores, mas o Railway cobra containers ociosos e o Fly.io exige mais configuração e operação.

**Pendente:** confirmar a regra atual de pausa por inatividade dos projetos gratuitos do Supabase, que pode afetar um uso mensal.

### ADR-41 — Staging único no lugar de preview completo por Pull Request

**Status:** Aceita. Altera os critérios da Fase 1.

**Decisão:** cada Pull Request ganha um preview do frontend na Vercel, apontando para um único ambiente de staging (um backend e um projeto Supabase só para testes). Não há backend nem banco separados por PR. Os testes de banco (migrações do zero, RLS e isolamento) continuam rodando no CI contra o Supabase local.

**Motivo:** um ambiente completo por PR (backend e banco próprios) é caro e trabalhoso para um projeto pessoal com um desenvolvedor. O CI já garante as migrações e as permissões; o staging cobre o teste manual integrado.

**Custo aceito:** dois PRs abertos ao mesmo tempo compartilham o staging, e uma migração de um PR pode afetar o teste de outro. Com um desenvolvedor, isso é raro e controlável.

**Revisitar:** se o projeto ganhar outros contribuidores ou os conflitos no staging se tornarem frequentes.

## Integridade dos dados

### ADR-42 — Consistência do campaign_id garantida por chaves estrangeiras compostas

**Status:** Aceita

**Decisão:** toda tabela filha que repete o `campaign_id` do pai (ou o `ruleset_id`, no caso de `rule_chunks`) usa uma chave estrangeira composta `(pai_id, campaign_id)` apontando para `unique (id, campaign_id)` no pai. `event_participants` ganha `campaign_id`. Em `campaign_chunks`, o par genérico `source_kind`/`source_id` é trocado por três colunas de fonte (`document_id`, `summary_session_id`, `ruling_id`), com a restrição de que exatamente uma esteja preenchida, cada uma com a sua chave composta.

**Motivo:** a coluna é repetida de propósito, para que as políticas de RLS filtrem sem join. Mas ela é a coluna da qual depende o controle de acesso: um filho com `campaign_id` diferente do pai ficaria visível para os membros da campanha errada. Uma garantia que depende do código falha com o primeiro bug; a chave composta faz o banco rejeitar a linha divergente.

**Alternativas descartadas:**

- **Confiar na aplicação:** mantém a regra de segurança fora do banco, contra o ADR-12.
- **Triggers que copiam o `campaign_id` do pai:** funcionam, mas escondem lógica e são mais difíceis de testar que uma restrição declarada.
- **Remover a coluna repetida e filtrar por join:** mais consistente, porém encarece as políticas de RLS, especialmente junto da busca vetorial.

**Custo aceito:** um `unique (id, campaign_id)` redundante em cada tabela pai e chaves mais longas.

**Fora do banco:** a referência de técnicas e decisões a `rule_entries` não verifica o sistema de regras da campanha (sem impacto em acesso, validada na aplicação), e a visibilidade copiada nos chunks (ADR-08), coberta por teste.

**Verificação:** o schema da arquitetura 2.1 foi executado num Postgres 16 descartável, na ordem do documento, e as restrições rejeitaram uma mudança de ficha com campanha divergente e um chunk com duas fontes.

## Permissões no banco

### ADR-43 — Funções auxiliares security definer para as políticas de RLS e para criar campanhas

**Status:** Aceita. Complementa o ADR-14.

**Decisão:** as políticas de RLS verificam o acesso por funções auxiliares `security definer` no schema `private`, que não é exposto pela API: `is_campaign_member(campaign_id)`, `is_campaign_gm(campaign_id)` e `shares_campaign_with(user_id)`. Elas devolvem só verdadeiro ou falso sobre o próprio usuário que chama, nunca dados das campanhas. A criação de uma campanha é feita pela função `public.create_campaign(nome, sistema)`, também `security definer`, que cria a campanha e registra quem chamou como mestre na mesma transação. Não existe política de inserção direta em `campaigns`. O trigger `private.ensure_campaign_keeps_gm`, que impede uma campanha de ficar sem mestre, também é `security definer`: quem acabou de sair da campanha já não enxerga as linhas dela pelo RLS, e a contagem de mestres ficaria errada.

Todas essas funções usam `set search_path = ''`, nomes totalmente qualificados e `auth.uid()` como única identidade, e só podem ser executadas pelo papel `authenticated`.

**Motivo:**

- Uma política de `campaign_members` que consulta `campaign_members` entra em recursão infinita. A função `security definer` faz a checagem de pertencimento sem passar pelo RLS da própria tabela.
- A matriz de permissões diz que só o mestre escreve em `campaigns`, mas uma campanha nova ainda não tem mestre. Criar a campanha e o primeiro mestre na mesma função evita uma janela em que a campanha existe sem nenhum membro.
- O ADR-14 continua valendo para as funções de **busca**, que devolvem conteúdo e por isso precisam respeitar o RLS de quem chama. As funções deste ADR não devolvem conteúdo.

**Alternativas descartadas:**

- **Consultar `campaign_members` direto na política:** recursão infinita.
- **Inserção direta em `campaigns` com um trigger que cria o mestre:** o `insert ... returning` confere a política de leitura antes de o trigger registrar o mestre, e a criação falharia.
- **Coluna `created_by` com leitura liberada ao criador:** daria acesso permanente a quem criou, mesmo depois de sair da campanha.

**Custo aceito:** funções que ignoram o RLS precisam de cuidado: um erro nelas vale para todas as políticas. Mitigação: funções pequenas, testadas com pgTAP, inacessíveis ao papel `anon` e fora do schema exposto pela API.

## Autenticação

### ADR-44 — Login por código de 6 dígitos enviado por e-mail, sem senha

**Status:** Aceita.

**Decisão:** o usuário entra digitando o e-mail e, em seguida, o código de 6 dígitos que o Supabase Auth envia para ele (`signInWithOtp` e `verifyOtp` com `type: 'email'`). O mesmo fluxo cria a conta de quem ainda não tem uma. A interface não oferece senha. O código vale por 10 minutos, os limites de envio e de verificação do Supabase continuam ativos, e a tela mostra a mesma mensagem genérica para código errado, expirado ou e-mail desconhecido. Os e-mails usam modelos próprios que mostram só o código, sem link. Em staging e produção, o envio usa um provedor de SMTP próprio; o serviço embutido do Supabase é só para testes. Os usuários do seed têm senha apenas no ambiente local, para os testes automatizados.

**Motivo:**

- Sem senha, não há senha para vazar, reutilizar ou redefinir. Um fluxo de redefinição de senha exigiria e-mail de qualquer forma.
- O mesmo fluxo serve para entrar e para criar a conta, então o mestre traz os jogadores sem um cadastro separado.
- Um código funciona quando o e-mail é aberto em outro aparelho, como o celular na mesa, e não é consumido por scanners de segurança de e-mail, como um link seria.

**Alternativas descartadas:**

- **E-mail e senha:** exige redefinição por e-mail, regras de senha e proteção contra senhas vazadas, para um ganho pequeno.
- **Link mágico:** o link entra no aparelho em que o e-mail foi aberto, e scanners de e-mail podem abri-lo antes do usuário e invalidá-lo.
- **Passkeys:** a melhor opção no longo prazo, mas o suporte do Supabase está em beta desde maio de 2026, com API que ainda pode mudar. Reavaliar quando ficar estável.
- **Login com Discord:** conveniente para grupos de RPG, mas prende a identidade a um provedor externo. Pode entrar depois como opção adicional.

**Custo aceito:** staging e produção dependem de um provedor de SMTP (uma conta a mais, com MFA, configurada na Fase 1 junto com a hospedagem), e o login depende da entrega do e-mail. Mitigação: o código vale por 10 minutos e pode ser reenviado; quando o cadastro for aberto ao público, entra um CAPTCHA.

## Deploy

### ADR-45 — Pipeline de deploy: staging e produção pelo GitHub Actions, migrações antes do código

**Status:** Aceita. Detalha os ADRs 40 e 41 e o critério de deploy da Fase 1.

**Decisão:**

- **Ordem.** Depois que o CI passa na `main`, o workflow de deploy roda, um de cada vez: no staging, aplica as migrações, publica a API e roda o smoke test; em produção, aplica as migrações, publica a API, roda o smoke test, publica o frontend e roda o smoke test de novo. As migrações vêm antes do código e não são desfeitas automaticamente; por isso cada migração precisa ser compatível com o código anterior (expand/contract).
- **Migrações.** Aplicadas com `supabase db push` usando a string de conexão do banco de cada ambiente, guardada como segredo do GitHub Environment correspondente (`staging`, `production`). Não se usa o access token do Supabase, que controla todos os projetos da conta.
- **Deploy da API.** O deploy automático do Render fica desligado (`render.yaml`). O workflow chama o deploy hook do serviço com `ref=<sha>`, o que fixa o commit publicado.
- **Deploy do frontend.** O deploy automático da `main` na Vercel fica desligado (`git.deploymentEnabled`), e o workflow chama o deploy hook de produção. Os previews dos PRs continuam automáticos e apontam para o staging. A verificar no primeiro deploy: se o hook funciona com o deploy automático desligado. Se não funcionar, o caminho oficial é o deploy pelo CLI da Vercel a partir do workflow.
- **Smoke test.** `scripts/smoke.ts` espera o commit novo aparecer no `/health` da API e numa `<meta>` do `index.html`, e então confere: `/me` sem token devolve 401, o CORS libera só a origem do frontend, sem credenciais, e o frontend tem a CSP e os cabeçalhos de segurança.
- **Rollback.** Se o smoke test da API falhar em produção, o frontend não é publicado e o workflow volta a API para o deploy anterior pela API do Render (`POST /v1/services/{id}/rollback`). O dono do projeto aceitou uma chave da API do Render com acesso à conta inteira, guardada só no environment `production`.
- **CORS dos previews.** Só a API de staging libera os previews da Vercel, pelo padrão `https://<projeto>-<hash de 9 caracteres>-<escopo>.vercel.app`, montado no código a partir do nome do projeto e do escopo (`VERCEL_PREVIEW_PROJECT`, `VERCEL_PREVIEW_SCOPE`). A validação do ambiente recusa essas variáveis em produção, que libera só a origem exata do frontend. O `WEB_ORIGIN` do staging é `http://localhost:5173`, para rodar o frontend local contra o staging.
- **CSP.** A política vai numa `<meta>` gerada no build com as origens do Supabase e da API daquele ambiente; `frame-ancestors` e os demais cabeçalhos ficam em `apps/web/vercel.json`.
- **E-mail.** Brevo no plano gratuito, sem domínio próprio, enviando de um endereço verificado na conta.
- **Regiões.** Render em Virginia e Supabase em `us-east-1`: a API faz várias consultas por requisição, e a latência entre ela e o banco pesa mais que a do navegador.

**Motivo:**

- Com o deploy automático ligado, o Render e a Vercel publicariam o código assim que a `main` mudasse, antes das migrações.
- O staging recebe cada versão antes da produção e pega erros de migração num banco que não tem dados reais.
- O hook com `ref` e o commit no `/health` tornam o deploy verificável: o smoke test sabe que está testando a versão nova, e não a anterior.
- Segredos de deploy ficam nos GitHub Environments, e `production` só aceita a `main`. O repositório não guarda nenhum.

**Alternativas descartadas:**

- **Deploy automático de cada provedor no push:** mais simples, mas sem ordem garantida entre migrações e código.
- **Access token do Supabase para as migrações:** dá acesso a todos os projetos da conta, quando só o banco de um ambiente é necessário.
- **Liberar `*.vercel.app` no CORS do staging:** qualquer projeto de qualquer conta da Vercel passaria.
- **Domínio próprio para o e-mail agora:** melhor entrega, mas é um custo e uma configuração a mais antes de existirem usuários além do grupo.

**Custo aceito:**

- Sem domínio, os e-mails podem cair no spam, e o remetente fica preso a um endereço pessoal. Revisitar quando o grupo começar a usar o sistema.
- A chave do Render com acesso à conta inteira é um segredo poderoso no GitHub. Revisitar: o Render oferece chaves só de deploy para CI; trocar por uma delas se o plano permitir.
- O plano gratuito do Render dorme sem uso, então o primeiro acesso depois de um tempo é lento, e o smoke test espera até 10 minutos.

## Busca

### ADR-46 — Busca sem diferença de acentos

**Status:** Aceita. Detalha o ADR-27.

**Decisão:** a busca do Shinobi no Sho ignora acentos, no nome e no texto. O sistema de regras passa a usar a configuração de busca `public.portuguese_unaccent`: uma cópia da `portuguese` que tira os acentos (extensão `unaccent`) antes de reduzir cada palavra ao radical. A função de busca também compara os nomes sem acentos.

**Motivo:** na mesa, a consulta é digitada no celular, quase sempre sem acentos. "lamina de raios" precisa achar "Lâmina de Raios".

**Alternativas descartadas:**

- **`unaccent` direto na coluna gerada:** a função não é imutável, e o Postgres só aceita funções imutáveis em colunas geradas. Daria para envolvê-la numa função própria marcada como imutável, mas a configuração de busca é o caminho que o Postgres prevê para dicionários como o `unaccent`, e fica no sistema de regras, como pede o ADR-27.
- **Mudar a configuração `portuguese` do próprio Postgres:** afetaria qualquer outro uso dela e não ficaria registrada no sistema de regras.

**Custo aceito:**

- O radical em português nem sempre junta plural e singular ("trovão" e "trovões", "metal" e "metais"). Isso vem do dicionário, não dos acentos, e fica para os evals mostrarem se pesa.
- A coluna `search` é calculada na gravação. Se as regras do `unaccent` mudarem numa atualização do Postgres, as entradas antigas só são recalculadas quando forem regravadas, por exemplo rodando a ingestão de novo.

## Personagens

### ADR-47 — Personagens e técnicas só são criados e apagados antes das mudanças aprovadas

**Status:** Aceita. Vale até a Fase 3. Ampliada pelo ADR-49 (o jogador também cria e apaga o próprio PC) e substituída na Fase 3 pelo ADR-54 (o jogador aplica as mudanças no próprio PC, com histórico).

**Decisão:** na Fase 2, o mestre cria personagens e técnicas e apaga personagens; as técnicas saem junto com o personagem. Ninguém edita um personagem nem uma técnica, e ninguém apaga uma técnica sozinha. O jogador não escreve nada. Quando a Fase 3 trouxer as mudanças aprovadas, uma nova migração troca a criação direta de técnicas pelo fluxo de aprovação.

**Motivo:** a matriz de permissões diz que a ficha e as técnicas só mudam por mudança aprovada, mas a aprovação só chega na Fase 3, e a conversão das fichas da mesa (Fase 2) precisa gravar personagens antes disso. Criar é o estado inicial, não uma mudança; sem edição, a regra da matriz nunca é quebrada. Um erro de conversão se corrige apagando o personagem e convertendo de novo.

**Alternativa descartada:** edição direta pelo mestre na Fase 2, retirada na Fase 3. Mais simples de usar, mas contradiz a matriz durante uma fase inteira e deixa um histórico de mudanças sem registro.

**Custo aceito:** corrigir uma técnica errada exige apagar e recriar o personagem inteiro, o que só é tolerável enquanto as fichas são poucas e convertidas uma vez.

### ADR-49 — O jogador cria o próprio PC

**Status:** Aceita. Amplia o ADR-47.

**Decisão:** além do mestre, o jogador cria e apaga o próprio PC numa campanha de que participa, e cria as técnicas dele. Só PC, sempre com ele mesmo como dono; um PC é sempre público. O jogador não cria NPC, não cria PC para outra pessoa e não mexe no PC de outro jogador. A regra do ADR-47 continua: ninguém edita personagem nem técnica, e uma técnica só sai junto com o personagem. O mestre continua podendo criar o PC de um jogador, e o jogador cria as técnicas nele.

**Motivo:** cada jogador conhece e mantém a própria ficha; depender do mestre para cadastrar todos os PCs atrasaria a conversão das fichas da mesa (decisão do dono do projeto). O mestre continua vendo tudo o que os jogadores criam, e a validação da ficha aponta o que não bate com o livro.

**Custo aceito:** os pontos concedidos pelo mestre (`grantedPoints` da ficha) são escritos por quem cria o personagem, inclusive o jogador. Até as mudanças aprovadas da Fase 3, o mestre confere esses pontos lendo a ficha.

## Custo de chakra

### ADR-48 — Formas do custo de chakra próprio e de onde ele vem

**Status:** Aceita. Detalha o ADR-29.

**Decisão:** o custo próprio de uma entrada tem três formas, no módulo do sistema: valor fixo (`fixed`), fórmula pelo nível usado (`perLevel` e `plus`) e dependente do texto (`seeText`), que o cálculo recusa em vez de inventar um número. Nas fórmulas do livro, "por nível do poder" é por **nível usado na ação**, como na regra geral (decisão do mestre). A ingestão lê o rótulo "Custo de Chakra" do livro: número vira `fixed`, as fórmulas "N por nível do poder" e "M +N por nível do poder" viram `perLevel`, "padrão do poder" não cria exceção, e o resto vira `seeText`. Para o que o rótulo não cobre, uma lista revisada pelo mestre no repositório (`apps/api/scripts/ingest/chakra-exceptions.ts`, só caminho e custo) vale mais que o rótulo. A ingestão lista para revisão só os poderes, efeitos e aptidões que falam de chakra sem custo próprio.

**Motivo:** no Livro Básico, 21 entradas têm o rótulo: 7 com número, 4 com fórmula (Rasengan), 1 com a regra geral e 9 que mandam ler o texto ou misturam custos de criação e de uso. Um campo só numérico perderia as fórmulas ou mostraria um número errado para as que dependem do texto. As 159 regras gerais que citam chakra explicam o recurso, não são técnicas com custo, e só enchiam a revisão.

**Alternativa descartada:** guardar o texto do rótulo e interpretá-lo na hora do cálculo. O cálculo ficaria espalhado e sem validação por schema, e um texto cortado na extração passaria despercebido.

**Custo aceito:** as entradas `seeText` não têm custo calculado; quem usa lê o texto. A lista revisada é mantida à mão, e um caminho que não existe mais no livro impede a gravação para não virar uma exceção esquecida.

## Convites

### ADR-50 — Entrada em campanha por código de convite

**Status:** Aceita.

**Decisão:** o mestre gera um código de convite para a campanha e manda para os jogadores; quem entra com o código vira jogador dela. O código tem 128 bits aleatórios e aparece uma vez só, quando é gerado; o banco guarda só o hash SHA-256 dele, em `campaign_invites`. Vale 7 dias, para quantas pessoas o mestre mandar, até ele revogar. Só o mestre da campanha gera (função `create_campaign_invite`, security invoker, pela política de insert), lê (sem o hash) e revoga. A entrada é a função `public.join_campaign(código)`, security definer como a `create_campaign` (ADR-43), com `search_path` vazio: ela só acrescenta quem chama, sempre como jogador, só devolve o id da campanha em que ele entrou, e não muda o papel de quem já é membro. Código errado, vencido ou revogado dão o mesmo erro.

**Motivo:** a mesa tem mestre e jogadores em contas diferentes, e nada deixava o mestre trazer os jogadores para a campanha. Quem ainda não é membro não enxerga a campanha nem o convite pelo RLS, por isso a entrada precisa de uma função que ignore o RLS, presa a acrescentar só quem chama. Guardar só o hash faz uma leitura do banco não dar acesso a nenhuma campanha.

**Alternativas descartadas:**

- **O mestre adiciona o jogador pelo e-mail:** qualquer mestre descobriria se um e-mail tem conta no sistema, e o jogador precisaria se cadastrar antes de ser convidado.
- **Um código por jogador, de uso único:** mais controle, mas mais trabalho para uma mesa de poucas pessoas que já combinam pelo grupo de mensagens. A revogação e os 7 dias limitam o estrago de um código vazado.

**Custo aceito:** quem recebe o código encaminhado também entra enquanto ele vale. O mestre vê os membros da campanha e pode remover quem não devia estar lá.

## Fichas

### ADR-51 — Salvar personagem: ficha validada pelo módulo, regra quebrada bloqueia, tudo numa transação

**Status:** Aceita.

**Decisão:** o personagem e as técnicas dele são salvos pela função `public.create_character`, security invoker, numa transação só: se uma técnica falhar, o personagem também não fica. O RLS de `characters` e `character_techniques` continua decidindo quem salva o quê (ADR-47, ADR-49). A função também confere que cada técnica aponta para uma entrada do sistema de regras da campanha, a conferência que a seção 3.9 da arquitetura deixava para a aplicação. Antes de salvar, a API valida a ficha pelo módulo do sistema da campanha, escolhido pelo nome do sistema: ficha fora do formato ou com uma **regra de criação quebrada não é salva** (decisão do dono do projeto); divergências nos totais escritos não bloqueiam. A ficha é guardada sem os totais escritos no papel: só o estado (ADR-31), e o app recalcula os totais.

**Motivo:** salvar o personagem e depois cada técnica em chamadas separadas deixaria personagens pela metade quando uma delas falhasse. Uma regra quebrada é um erro de ficha que o sistema existe para evitar; o caminho certo para o que o mestre concedeu além da tabela são os pontos concedidos (`grantedPoints`). Um total escrito errado, por outro lado, não fica guardado, então não precisa impedir nada.

**Alternativa descartada:** validar a ficha no banco. As regras do sistema ficam no módulo do sistema (CLAUDE.md, Domínio), escritas em TypeScript e testadas lá; repetir em SQL criaria duas versões das mesmas regras.

**Custo aceito:** a validação da ficha depende de a API ser o único caminho de escrita. Quem escrevesse direto no banco com o próprio JWT poderia gravar uma ficha que o módulo recusaria; o RLS continua impedindo que ele escreva onde não pode.

## LLM

### ADR-52 — Provedor de LLM: Cloudflare Workers AI, no plano gratuito, sem treino com o conteúdo e com troca por configuração

**Status:** Aceita. Vale para a extração das anotações da Fase 3. O provedor de embeddings continua em aberto, para a Fase 4. **Atualizada em 8 de dezembro de 2026:** o provedor principal passou da Groq para a Cloudflare Workers AI, a reserva prevista na primeira versão. Não foi possível criar a conta na Groq: o login falhou com GitHub, Google e e-mail ("Invalid session token"), em dois navegadores, em janela anônima e depois de apagar os dados do site. A Groq vira a alternativa.

**Decisão:** as chamadas de LLM vão para a **Cloudflare Workers AI**, no plano gratuito, com o modelo **`@cf/openai/gpt-oss-120b`** (o mesmo `gpt-oss-120b` da primeira versão):

- **Sem treino nem retenção do conteúdo.** A documentação da Workers AI ("Your Data and Workers AI", consultada em 8 de dezembro de 2026) diz que a Cloudflare não usa o conteúdo processado (os prompts incluídos) para treinar modelos nem para melhorar serviços sem consentimento explícito, e que o processa só pelo tempo necessário para atender a chamada. O conteúdo só fica guardado se a conta usar um serviço de armazenamento junto, ou os logs e o cache do AI Gateway. O projeto não usa nenhum deles nas chamadas de LLM.
- **Saída estruturada quando houver.** Não foi confirmado que a Workers AI aplica um JSON schema estrito a este modelo. Isso não muda a fronteira: toda saída passa pela validação com Zod antes de ser usada ou gravada (CLAUDE.md), e uma saída inválida não grava nada.
- **Sem SDK.** A Workers AI tem um endereço no formato da OpenAI (`/ai/v1/chat/completions`, por conta), e um cliente pequeno com `fetch` basta. Endereço, modelo e chave vêm da configuração do backend; o token fica só no Render, nunca no frontend nem no repositório. O token tem só a permissão da Workers AI.
- **Alternativa: Groq**, no plano gratuito, com o mesmo modelo, saída estrita e retenção zero ligada, se a conta um dia puder ser criada. O contrato da Groq (Services Agreement, seção 4.2, versão de 22 de junho de 2026) proíbe usar entradas e saídas para treinar modelos sem permissão do cliente. Trocar de provedor é mudar a configuração, não o código.

**Motivo:**

- **Orçamento zero.** O projeto não pode pagar por serviços. O plano gratuito da Workers AI dá 10.000 "neurons" por dia, sem cartão, renovados à meia-noite UTC. Pelos preços publicados para o `gpt-oss-120b` (cerca de 31.800 neurons por milhão de tokens de entrada e 68.200 por milhão de saída), uma extração com uns 5.000 tokens de entrada e 2.000 de saída custa uns 300 neurons: cerca de 30 extrações por dia, muito mais que uma chamada por sessão registrada (ADR-22).
- **Material reservado ao mestre.** As anotações trazem segredos da campanha, e a Cloudflare não treina com elas nem as guarda.
- **O mesmo modelo.** A avaliação prevista e o que se sabe do modelo continuam valendo.

**Alternativas descartadas** (pesquisa de dezembro de 2026):

- **Gemini (Google), plano gratuito:** usa as entradas e saídas para melhorar os produtos, com possível leitura humana. Inaceitável para material do mestre.
- **Mistral, plano gratuito:** treina com os dados por padrão, com opção de desligar. Fica como alternativa se a Cloudflare e a Groq falharem, com a opção desligada.
- **OpenRouter, modelos gratuitos:** 50 pedidos por dia, e alguns hosts gratuitos treinam com os prompts.
- **SambaNova:** 20 pedidos por dia, retenção não declarada e exigência de cartão incerta.
- **Scaleway:** boa privacidade (Europa), mas o milhão de tokens gratuitos é único e pede um meio de pagamento.
- **Cerebras, NVIDIA, Hugging Face, GitHub Models:** só crédito de teste com cartão, uso gratuito só para testes, créditos gratuitos extintos ou serviço para protótipos.
- **Anthropic e OpenAI:** sem plano gratuito de API.
- **Modelo local (Ollama):** de graça e privado, mas o backend no Render não alcança a máquina de ninguém.

**Custo aceito:**

- **Qualidade em português não medida.** O cartão do modelo dá 85,3 em português no MMMLU (raciocínio alto), perto do o4-mini, mas não há medida em português do Brasil nem para esta tarefa. Por isso a Fase 3 inclui um conjunto pequeno de avaliação, rotulado à mão a partir de anotações reais da mesa. Se a qualidade não bastar, revisamos esta decisão.
- **Limite diário.** Quando os 10.000 neurons do dia acabam, as chamadas falham até a meia-noite UTC. Resumos de terceiros falam também em cerca de 30 pedidos por minuto e 1.000 por dia para este modelo. O código trata o erro de limite com uma mensagem clara e sem repetir a chamada sozinho.
- **Saída estruturada não confirmada.** Sem um schema estrito aplicado pelo provedor, mais respostas podem vir fora do formato. O Zod recusa, nada é gravado, e o mestre tenta de novo.
- **Dependência de um plano gratuito**, que pode mudar. A troca por configuração e a alternativa na Groq limitam o estrago.
- **Dados fora do Brasil.** A Workers AI roda na rede global da Cloudflare, sem garantia de região no plano gratuito.

## Como a mesa funciona

### ADR-53 — Os jogadores enviam as anotações da sessão, e o mestre aprova o que vira oficial

**Status:** Aceita. Substitui a parte do ADR-22 que diz que só o mestre escreve as anotações.

**Decisão:** qualquer membro da campanha envia as anotações de uma sessão. A anotação enviada por um jogador fica visível só para ele e para o mestre. O **mestre** escolhe quais anotações passar pela extração (ADR-52); a chamada ao LLM roda com o JWT dele, e o resultado nasce como proposta, com os eventos ocultos (ADR-33). Nada vale antes da aprovação do mestre, como no ADR-22. A extração propõe eventos e resumo; decisões de regra não são extraídas (ADR-35, atualização).

**Motivo:** na mesa, o mestre quase não faz anotações e lembra da sessão de cabeça; quem às vezes anota são os jogadores (respostas do questionário, dezembro de 2026). Com só o mestre escrevendo, a extração quase nunca seria usada. Deixar o mestre disparar a extração mantém a escrita de eventos e resumos só nas mãos dele, e uma chamada ao LLM só acontece quando ele quer.

**Alternativa descartada:** a extração rodar sozinha quando o jogador envia. Exigiria dar ao jogador permissão de gravar propostas de eventos, e gastaria cota do plano gratuito com anotações que o mestre talvez nem use.

**Custo aceito:** as anotações de vários jogadores podem contar a mesma sessão de jeitos diferentes, e o mestre concilia na aprovação. Um jogador pode escrever uma instrução escondida na anotação (prompt injection); a defesa continua sendo a aprovação do mestre, que vê de quem veio cada anotação.

### ADR-54 — O jogador aplica as mudanças na ficha do próprio personagem

**Status:** Aceita. Substitui, para os jogadores, a regra "a ficha só muda por mudança aprovada" (CLAUDE.md, matriz de permissões, seção 3.3 da arquitetura) e a regra provisória do ADR-47.

**Decisão:** o jogador muda a ficha e as técnicas do próprio PC sem esperar o mestre: subir de nível, gastar os pontos ganhos na sessão, aprender uma técnica. Cada mudança é validada pelo módulo do sistema, e uma regra de criação quebrada bloqueia, como no ADR-51. A mudança e o registro no histórico acontecem na mesma transação: quem mudou, quando, em qual sessão, o motivo e o que mudou. O mestre vê o histórico de todos os personagens e muda qualquer um; para desfazer, aplica uma mudança de correção, que também fica no histórico. Os pontos que o mestre concede ao fim da sessão (de atributo, de perícia e de poder, normalmente em dois dos três tipos, na quantidade que ele decidir) entram como uma mudança com o motivo, e a validação passa a contar também os pontos de poder concedidos.

**Motivo:** na mesa, quem mantém a ficha é o próprio jogador (respostas do questionário, dezembro de 2026). Uma fila de aprovação para cada ponto gasto seria abandonada. A validação por código pega os erros de regra, e o histórico deixa o mestre conferir quando quiser.

**Alternativa descartada:** o jogador propõe e o mestre aprova cada mudança, como previa a matriz. Mais controle, mas um trabalho que o mestre da mesa não faz hoje.

**Implementação:** a função `public.apply_character_change` aplica a mudança e grava o histórico numa transação. Ela é `security definer`, como a `create_campaign` (ADR-43), porque escreve onde quem chama não escreve direto: depois da criação, ninguém tem update em `characters` nem delete em `character_techniques`, então o banco garante que toda mudança fica no histórico. A função confere a permissão da matriz (o mestre em qualquer personagem, o jogador no próprio PC) e dá o mesmo erro para quem não pode e para um personagem que não existe. O motivo é obrigatório. A ficha chega já validada pelo módulo na API (ADR-51).

**Custo aceito:** o jogador registra os pontos concedidos pelo mestre, e o app não tem como saber se o mestre concedeu mesmo. O histórico, com o motivo de cada mudança, é o que permite ao mestre conferir. O que o LLM propõe continua precisando da aprovação do mestre (CLAUDE.md): esta decisão vale para mudanças feitas por uma pessoa, não pela extração.

## Adiado e em aberto

O MVP tem uma campanha, os dois papéis e as visibilidades `public` e `gm_only`. O resto fica para depois, quando os evals mostrarem necessidade.

| Item | Status | Observação |
| --- | --- | --- |
| Visibilidade privada por personagem | Adiada | Visível só para o dono do personagem e para o mestre. |
| Revelação guiada pelo progresso da campanha | Adiada | O sistema sugere liberar documentos de sessões já jogadas; o mestre decide. |
| Botão "perguntar ao mestre" | Adiada | Iniciado pelo jogador, sem canal lateral. |
| Alerta ao mestre sobre temas perguntados | Adiada | Exige um caminho privilegiado isolado e auditado. |
| Busca híbrida e reranking | Adiada | Só se os evals mostrarem que a busca vetorial não basta. |
| Filtros por metadado (sessão, personagem) | Adiada | Primeiro passo antes de qualquer abordagem com grafos. |
| Versão pública com corpus aberto | Adiada | Depende da ingestão desacoplada da fonte (ADR-02). |
| Ingestão do Guia Avançado do Shinobi | Adiada | O guia (edição de 10 anos, compatível com a 4.1b) revisa aptidões, efeitos, equipamentos e manobras do Livro Básico. Antes de ingerir, é preciso um ADR sobre como uma entrada revisada substitui a original. |
| Layout e estilo pensados para o celular | Feito (dezembro de 2026) | Feito depois das partes principais da Fase 3, como o dono do projeto pediu, em quatro partes: estilo base e navegação, página da campanha, página da sessão e acabamento. Decisões: visual sóbrio e neutro, com modo claro e escuro seguindo o aparelho; telas separadas com endereço depois do "#" (o voltar do celular funciona e a Vercel não precisa reescrever caminhos); abas embaixo no celular e no topo em tela larga; uma folha de estilo própria (a CSP continua `style-src 'self'`), fontes do sistema, sem dependências novas. |

**Questões em aberto:**

- [ ] Desnormalizar a visibilidade (ADR-08) compensa, ou o join tem performance suficiente no volume real?
- [ ] Qual limite de distância descarta resultados irrelevantes (ADR-16)?
- [ ] Onde roda o fine-tuning: API de provedor ou modelo aberto com LoRA (técnica que treina só pequenas matrizes adicionais, sem alterar o modelo inteiro)? Verificar opções e preços atuais.
