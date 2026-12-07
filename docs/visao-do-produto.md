# Visão do produto — Assistente de RPG de mesa

## Problema

Um grupo de amigos joga RPG de mesa cerca de uma vez por mês, com mais de uma mesa acontecendo ao mesmo tempo. A mesma pessoa pode ser jogadora em uma mesa e mestre em outra. Com o intervalo longo entre sessões e várias campanhas em paralelo, três problemas se repetem:

- **Os jogadores esquecem a história e o próprio personagem.** Depois de um mês, não têm certeza de como estava a história de uma campanha, se subiram de nível numa sessão ou como a última sessão terminou.
- **O mestre administra tudo à mão.** Controlar cada detalhe de cada sessão manualmente gera erros, lacunas e falta de registro do que aconteceu, incluindo as decisões sobre regras. Quando o mestre também joga em outra mesa, o problema aumenta.
- **Regras e mecânicas do sistema são esquecidas com o tempo**, por jogadores e mestres, e consultá-las toma tempo da sessão.

Além disso, erros de manutenção na ficha de personagem causam ruído nas mesas.

## Usuários

**Mestre.** Precisa dos recursos do sistema de regras para agilizar a parte técnica da sessão. Tem acesso a informações que os jogadores não têm: roteiro, segredos da história, NPCs, criaturas e qualquer outro material do livro reservado ao mestre. Decide como as regras funcionam na sua mesa.

**Jogador.** Precisa das regras e mecânicas do sistema, das decisões do mestre sobre regras, das informações do próprio personagem e da parte da história que já é conhecida por ele.

As regras do sistema são de acesso igual para todos. O papel de uma pessoa é definido por campanha: ela pode ser mestre em uma e jogadora em outra.

## Casos de uso do MVP

**Antes da sessão**

1. O jogador quer ver um resumo do que aconteceu nas últimas sessões de uma campanha, para chegar à próxima sabendo onde a história parou.
2. O jogador quer ver o que mudou no seu personagem a cada sessão (nível, itens, recursos), para confirmar que a ficha está correta.
3. O mestre quer saber o que já foi estabelecido sobre um lugar ou NPC antes de improvisar, para não contradizer algo dito sessões atrás.

**Durante a sessão**

4. O jogador quer consultar como funciona uma técnica, habilidade ou aptidão do seu personagem, pelo nome do livro ou pelo nome que deu a ela, para usá-la no mesmo turno sem travar o combate.
5. O jogador quer perguntar como duas regras interagem numa situação específica, para resolver a dúvida sem debate na mesa.
6. O mestre quer encontrar uma criatura e seus dados de ficha, para montar um encontro sem pausar o jogo.
7. O mestre quer consultar o histórico de interações de um personagem com NPCs e outros jogadores, para decidir os testes sociais com base no que realmente aconteceu.

**Depois da sessão**

8. O mestre quer registrar o que aconteceu na sessão a partir das anotações dele ou dos jogadores, para manter um histórico confiável sem administrar cada detalhe à mão.
9. O mestre quer registrar a sua decisão sobre uma regra, para que ela valha nas próximas consultas da campanha.

## Requisitos não funcionais

- **Tempo de resposta:** consultas feitas durante a sessão precisam responder em poucos segundos. Consultas por nome ou por filtros (casos 4 e 6) respondem de forma praticamente instantânea, pela busca direta. Perguntas abertas ao assistente (caso 5) mostram a resposta progressivamente. Os limites exatos serão definidos por medição.
- **Várias campanhas:** o sistema suporta várias campanhas desde o início, isoladas entre si.
- **Sigilo:** informações reservadas ao mestre nunca chegam aos jogadores.
- **Decisões do mestre valem mais que o livro:** dentro de uma campanha, quando existe uma decisão do mestre sobre uma regra, ela prevalece sobre o texto do livro.

## Onde a IA entra

O sistema é organizado em três camadas, e cada uma usa a ferramenta certa para o problema.

**1. Base determinística (sem IA).**

- Regras do livro como entradas estruturadas: cada técnica, criatura, aptidão e condição é um registro com nome, tipo e texto.
- Decisões do mestre ligadas às entradas do livro a que se referem.
- Consultas por nome e por filtros, com busca textual do Postgres, incluindo os nomes personalizados das técnicas de cada personagem.
- Cálculo e validação da ficha de personagem, feitos por código a partir das regras do sistema. A ficha guarda só o estado atual do personagem.
- Histórico de mudanças da ficha, registrado no momento em que cada mudança é aprovada.
- Histórico de interações de um personagem, por consulta aos eventos registrados.
- Controle de acesso.

**2. IA na entrada dos dados.**

- As anotações de sessão, enviadas pelo mestre ou pelos jogadores, viram eventos estruturados e um resumo da sessão propostos. O mestre revisa e aprova antes do registro. As decisões de regra, raras na mesa, o mestre cadastra à mão. O resumo é gerado uma vez, não a cada consulta.
- O livro do sistema vira entradas estruturadas por extração determinística (código). O LLM entra só como plano B, para as partes irregulares, sempre com validação por schema.

**3. IA na consulta, só para perguntas abertas.**

- Interação entre regras (caso 5).
- Perguntas abertas sobre a história (caso 3).
- Perguntas que cruzam fontes diferentes, como a ficha do personagem, as regras e as decisões do mestre.

Na interface, isso aparece como dois caminhos: uma busca instantânea, que resolve a maioria das consultas, e um assistente para as perguntas abertas.

A camada 3 também vai interpretar ações descritas pelos jogadores em texto livre, numa fase posterior.

## Fora do escopo

- Montagem de mapas
- Jogo online
- Chat entre os participantes
- Criação de histórias pela IA
- Voz (VoIP)
- Rolagem de dados: os dados são rolados fisicamente, e o resultado é informado ao sistema
- Planejamento de evolução do personagem: a ficha guarda só o estado atual
- Importação de fichas em PDF: as fichas existentes são convertidas uma única vez

## Critérios de sucesso

**Medidos fora da mesa, com evals:**

- As respostas sobre regras estão corretas na grande maioria das perguntas de um conjunto de teste.
- Quando existe uma decisão do mestre sobre a regra, a resposta usa a decisão.
- As respostas sobre a história não inventam fatos que não estão nos registros.
- O assistente escolhe a ferramenta certa para cada pergunta do conjunto de teste.

**Observados na mesa:**

- Numa sessão, ninguém precisou abrir o livro ou o PDF para algo que o sistema deveria responder.
- As consultas responderam rápido o bastante para não travar o jogo.

**Entre sessões:**

- Os jogadores chegam à sessão sabendo onde a história parou.

**Nas fichas:**

- Nenhum erro de ficha causado por cálculo manual.

Os números exatos serão definidos quando existirem os primeiros evals.

## Situação atual

- **Primeiro sistema de regras:** Naruto Shinobi no Sho, de uma campanha que o grupo está começando. Os livros são PDFs com texto selecionável, em português.
- **Validação com dados reais:** antes de implementar a camada 3, registrar as dúvidas que surgirem numa sessão real, com as palavras exatas usadas. Essa lista mostra quanto das consultas é resolvido pela busca direta e quanto exige o assistente, e vira a primeira versão do conjunto de teste dos evals.

## Questões em aberto

- **Decisões do mestre:** tipos de decisão, decisões que valem só para uma cena, visibilidade e forma de exibição dependem das respostas do questionário enviado ao mestre.
- **Visibilidade por personagem:** eventos como uma compra suspeita não deveriam ser vistos por todos os jogadores. Fica fora do MVP, mas é o primeiro item depois dele.
