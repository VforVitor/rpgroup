# Arquitetura em diagramas — Assistente de RPG

Resumo visual da arquitetura até a versão 2.1 e o ADR-42. O detalhamento está em `docs/arquitetura.md` e em `docs/adr/`.

## 1. Componentes

```mermaid
flowchart LR
  subgraph Cliente
    FE["Frontend<br/>React + Vite (Vercel)"]
  end
  subgraph Servidor ["Backend: Hono em Node (Render)"]
    BD["Busca direta<br/>sem LLM"]
    AST["Assistente<br/>agente somente leitura"]
    EX["Extração das anotações<br/>eventos, resumo, decisões"]
  end
  subgraph Supabase
    AUTH["Autenticação"]
    PG[("Postgres + pgvector<br/>RLS em todas as tabelas")]
  end
  LLM["Provedor de LLM<br/>e de embeddings (a decidir na Fase 4)"]
  JOB["Script de ingestão do livro"]

  FE -->|login| AUTH
  FE -->|JWT do usuário| BD & AST & EX
  BD -->|JWT do usuário| PG
  AST -->|JWT do usuário| PG
  EX -->|JWT do mestre| PG
  AST --> LLM
  EX --> LLM
  JOB -->|service_role| PG
  JOB -.->|só como plano B| LLM
```

- O navegador nunca fala com o LLM; a chave da API fica no servidor.
- O script de ingestão é o único caminho com `service_role` (ADR-13).

## 2. As três camadas

```mermaid
flowchart TB
  C3["Camada 3: IA na consulta<br/>só perguntas abertas: interação entre regras,<br/>história, perguntas que cruzam fontes"]
  C2["Camada 2: IA na entrada<br/>anotações viram eventos, resumo e decisões,<br/>sempre com aprovação do mestre"]
  C1["Camada 1: base determinística<br/>entradas do livro, decisões do mestre, fichas, técnicas,<br/>sessões, eventos, histórico, permissões"]
  C3 -->|consulta| C1
  C2 -->|propõe e grava após aprovação| C1
```

## 3. Modelo de dados

```mermaid
erDiagram
  PROFILES ||--o{ CAMPAIGN_MEMBERS : participa
  CAMPAIGNS ||--o{ CAMPAIGN_MEMBERS : tem
  RULESETS ||--o{ CAMPAIGNS : usa
  RULESETS ||--o{ RULE_ENTRIES : contem
  RULE_ENTRIES ||--o{ RULE_ENTRIES : agrupa
  RULE_ENTRIES ||--o{ RULE_CHUNKS : gera
  CAMPAIGNS ||--o{ SESSIONS : tem
  SESSIONS ||--o| SESSION_SUMMARIES : resume
  CAMPAIGNS ||--o{ CHARACTERS : tem
  CHARACTERS ||--o{ CHARACTER_TECHNIQUES : conhece
  RULE_ENTRIES ||--o{ CHARACTER_TECHNIQUES : define
  CHARACTERS ||--o{ CHARACTER_CHANGES : historico
  SESSIONS ||--o{ SESSION_EVENTS : registra
  SESSION_EVENTS ||--o{ EVENT_PARTICIPANTS : envolve
  CHARACTERS ||--o{ EVENT_PARTICIPANTS : participa
  CAMPAIGNS ||--o{ CAMPAIGN_RULINGS : decide
  RULE_ENTRIES ||--o{ CAMPAIGN_RULINGS : refere
  CAMPAIGNS ||--o{ CAMPAIGN_DOCUMENTS : guarda
  CAMPAIGN_DOCUMENTS ||--o{ CAMPAIGN_CHUNKS : gera
  SESSION_SUMMARIES ||--o{ CAMPAIGN_CHUNKS : gera
  CAMPAIGN_RULINGS ||--o{ CAMPAIGN_CHUNKS : gera
  CAMPAIGNS ||--o{ CONVERSATIONS : tem
  CONVERSATIONS ||--o{ MESSAGES : contem

  RULESETS {
    uuid id PK
    text name
    regconfig language
  }
  CAMPAIGN_MEMBERS {
    uuid campaign_id PK
    uuid user_id PK
    member_role role "gm ou player"
  }
  RULE_ENTRIES {
    uuid id PK
    uuid ruleset_id FK
    uuid parent_id FK "poder do efeito"
    text kind
    text name
    text source_path "chave da ingestao"
    jsonb data
    text body
    tsvector search
  }
  SESSION_SUMMARIES {
    uuid session_id PK
    text content
    review_status status
  }
  CHARACTERS {
    uuid id PK
    uuid campaign_id FK
    character_kind kind "pc ou npc"
    uuid owner_user_id FK
    visibility visibility
    jsonb sheet "so estado atual"
  }
  CHARACTER_TECHNIQUES {
    uuid id PK
    uuid character_id FK
    uuid entry_id FK
    text custom_name
    int power_level
  }
  CHARACTER_CHANGES {
    uuid id PK
    uuid character_id FK
    jsonb change
    review_status status
  }
  SESSION_EVENTS {
    uuid id PK
    uuid session_id FK
    text description
    visibility visibility "nasce gm_only"
    review_status status "nasce proposed"
  }
  CAMPAIGN_RULINGS {
    uuid id PK
    uuid campaign_id FK
    uuid entry_id FK
    text question
    text ruling
    visibility visibility "nasce public"
    review_status status
  }
  CAMPAIGN_CHUNKS {
    uuid id PK
    uuid campaign_id
    visibility visibility "copiada da fonte"
    uuid document_id FK "exatamente uma fonte"
    uuid summary_session_id FK
    uuid ruling_id FK
    vector embedding
    text embedding_model
  }
```

As tabelas filhas repetem o `campaign_id` do pai para o RLS filtrar sem join, e chaves estrangeiras compostas `(pai_id, campaign_id)` garantem que ele nunca diverja do pai (ADR-42). O diagrama mostra só os relacionamentos, não essas chaves.

## 4. Permissões

| Tabela | Jogador lê | Mestre lê | Quem escreve |
| --- | --- | --- | --- |
| `profiles` | O próprio e os de quem divide uma campanha | Idem | O próprio usuário |
| `rulesets` | Todos | Todos | Só migrações e ingestão |
| `campaigns`, `campaign_members` | Campanhas das quais é membro | Idem | Qualquer usuário cria e vira mestre; depois, o mestre |
| `sessions` | Todas da campanha | Todas | Mestre |
| `session_summaries` | Só aprovados | Todos | Mestre |
| `rule_entries`, `rule_chunks` | Do sistema das suas campanhas | Idem | Só o script de ingestão |
| `characters` | PCs e NPCs públicos | Todos | Mestre; ficha por mudança aprovada |
| `character_techniques` | De PCs e NPCs públicos | Todas | Por mudança aprovada |
| `character_changes` | Aprovadas e as próprias | Todas | Membros propõem; mestre decide |
| `session_events`, `event_participants` | Aprovados e públicos | Todos | Mestre |
| `campaign_rulings` | Aprovadas e públicas | Todas | Mestre |
| `campaign_documents`, `campaign_chunks` | Públicos | Todos | Mestre |
| `conversations`, `messages` | Só as próprias | Só as próprias | O dono |

E o isolamento entre campanhas: um membro da campanha A não lê nada da campanha B.

## 5. Ingestão do livro

```mermaid
flowchart TB
  A["PDF do livro"] --> B["Marcadores internos<br/>limites e hierarquia das entradas"]
  B --> C["Página cortada em duas colunas<br/>extração do texto"]
  C --> D["Expressões regulares<br/>campos no padrão Rótulo: valor"]
  D --> E{"Passa no schema<br/>do módulo do sistema?"}
  E -->|não| F["Relatório de revisão"]
  F -.->|partes irregulares| G["LLM como plano B<br/>mesma validação"]
  G --> E
  E -->|sim| H{"Descrição menciona chakra?"}
  H -->|sim| I["Marcada para revisão manual<br/>custo pode ser exceção"]
  H -->|não| J["Upsert idempotente<br/>chave: sistema + source_path"]
  I --> J
  J --> K["Chunks e embeddings<br/>só das entradas que mudaram"]
```

## 6. Anotações de sessão

```mermaid
sequenceDiagram
  participant M as Mestre
  participant BE as Backend
  participant LLM as Provedor de LLM
  participant DB as Supabase
  M->>BE: envia as anotações
  BE->>DB: salva como documento gm_only (JWT do mestre)
  BE->>LLM: extrai eventos, resumo e decisões (saída estruturada)
  LLM-->>BE: propostas
  BE->>BE: valida por schema e liga participantes a personagens
  BE->>DB: grava tudo como proposed
  M->>BE: revisa, edita e aprova
  BE->>DB: aprova e define a visibilidade
  BE->>DB: gera chunks do resumo e das decisões aprovadas
```

## 7. Consulta

```mermaid
flowchart TB
  Q["Pergunta do usuário"] --> T{"Aponta para uma entrada<br/>ou um filtro?"}
  T -->|sim| BD["Busca direta<br/>texto exato do livro + decisões do mestre<br/>nomes personalizados resolvidos"]
  T -->|não, pergunta aberta| AG["Assistente"]
  AG --> L{"Escolhe uma ferramenta"}
  L --> F1["Estruturadas<br/>entrada, técnica, ficha,<br/>interações, resumos"]
  L --> F2["Semânticas<br/>regras e decisões"]
  L --> F3["Combinada<br/>filtro + busca vetorial na campanha"]
  F1 & F2 & F3 --> R["Resultado com RLS aplicado"]
  R --> V{"Informação suficiente?<br/>máximo de 5 chamadas"}
  V -->|não| L
  V -->|sim| RESP["Resposta em streaming<br/>citações validadas pelo código<br/>decisão do mestre prevalece"]
```

## 8. Autorização na busca

```mermaid
sequenceDiagram
  participant U as Usuário
  participant BE as Backend
  participant DB as Postgres
  participant LLM as Provedor de LLM
  U->>BE: pergunta (JWT)
  BE->>DB: função de busca security invoker, com o JWT do usuário
  DB->>DB: RLS remove o que o usuário não pode ver
  DB-->>BE: só chunks permitidos
  BE->>BE: descarta resultados acima do limite de distância
  BE->>LLM: contexto apenas com os chunks permitidos
  LLM-->>BE: resposta e ids das fontes
  BE->>BE: confere se cada id veio da busca
  BE-->>U: resposta (sem carregar imagens externas)
```

## 9. Entrega contínua

```mermaid
flowchart LR
  subgraph PR ["Em cada Pull Request"]
    A["Instala com cache"] --> B["Lint, tipos, testes,<br/>segurança em paralelo"]
    B --> C["Banco local: migrações do zero,<br/>pgTAP, isolamento"]
    C --> D["Build"] --> E["Preview do frontend (Vercel)<br/>apontando para o staging"]
  end
  subgraph MAIN ["No merge na main"]
    F["Build"] --> G["Migrações"] --> H["Deploy"] --> I["Smoke test"]
    I -->|falhou| J["Rollback do código"]
  end
  PR -->|branch protection| MAIN
```

No MVP, não há backend nem banco por PR: os previews do frontend usam um único ambiente de staging, e os testes de banco rodam no CI contra o Supabase local (ADR-41).

## 10. Ainda a decidir

Já decididos: React com Vite na Vercel (ADR-38), Hono em Node no Render (ADR-39 e ADR-40) e staging único para os previews (ADR-41).

- Provedor de LLM e de embeddings, com bom desempenho em português, e a dimensão do vetor.
- Chunking das anotações de sessão e valor do limite de distância.
- Ferramenta de observabilidade.
- Detalhes das decisões do mestre, que dependem do questionário.
- Estratégia de recuperação para interação entre regras: chunks ou seções inteiras do livro, a comparar nos evals.
