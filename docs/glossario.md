# Glossário — Assistente de RPG de mesa

| Termo | O que significa |
| --- | --- |
| ADR | Architecture Decision Record: registro curto de uma decisão, com motivo, alternativa descartada e custo aceito. |
| Agente | Loop em que o modelo escolhe ferramentas, recebe os resultados e decide o próximo passo. |
| ANN | Approximate Nearest Neighbor: busca vetorial rápida por índice, com pequena perda de precisão. |
| Anon (chave) | Chave pública do Supabase, para visitantes não autenticados; o RLS se aplica. |
| Artefato | O pacote final gerado pelo build, pronto para rodar. |
| Branch protection | Regras do repositório que impedem o merge se as verificações falharem. |
| Build once, deploy many | Gerar o artefato uma vez e publicar o mesmo em todos os ambientes. |
| Canal lateral | Quando o comportamento do sistema revela o que o conteúdo esconde. |
| CD | Continuous Delivery (pronto para produção, com aprovação) ou Continuous Deployment (vai sozinho para produção). |
| Chunk | Pedaço de um documento, indexado e recuperado individualmente. |
| CI | Continuous Integration: cada mudança é compilada e testada automaticamente. |
| `CLAUDE.md` | Arquivo que o Claude Code lê em toda sessão como contexto do projeto. |
| `content_hash` | Impressão digital do conteúdo, para detectar se algo mudou. |
| Critério de aceite | Resultado observável que define quando uma tarefa está pronta. |
| Drift | Divergência entre o schema de um banco e o que está no repositório. |
| Embedding | Vetor de números que representa o significado de um texto. |
| Eval | Avaliação automatizada da qualidade de um sistema com LLM. |
| Expand/contract | Mudar o schema em etapas: adicionar o novo, migrar o uso, remover o antigo. |
| Few-shot | Colocar alguns exemplos no prompt para orientar o modelo. |
| Fine-tuning | Treinar um modelo existente com exemplos próprios. |
| FTS | Full-text search: busca textual com suporte a variações de palavras. |
| GIN | Tipo de índice do Postgres usado na busca textual. |
| HITL | Human-in-the-loop: uma pessoa aprova o que o sistema propõe antes de ter efeito. |
| Idempotente | Executar várias vezes produz o mesmo resultado que executar uma vez. |
| JWT | JSON Web Token: token assinado que identifica o usuário autenticado. |
| `jsonb` | Tipo do Postgres que guarda JSON em formato binário, consultável. |
| Lint | Análise automática do código em busca de erros, sem executá-lo. |
| LLM | Large Language Model: modelo de linguagem como Claude ou GPT. |
| LLM como juiz | Usar um modelo para avaliar as respostas de outro. |
| Lockfile | Arquivo que fixa a versão exata de cada dependência (`package-lock.json`). |
| LoRA | Técnica de fine-tuning que treina só pequenas matrizes adicionais. |
| Menor privilégio | Cada processo usa só as permissões de que precisa. |
| Migração | Arquivo SQL versionado que descreve uma mudança no banco. |
| Monorepo | Um repositório com várias partes do sistema. |
| MRR | Mean Reciprocal Rank: em que posição, em média, aparece o primeiro resultado certo. |
| MVP | Minimum Viable Product: a menor versão que já entrega valor. |
| npm workspaces | Recurso do npm para vários pacotes num repositório, com uma instalação. |
| NPC / PC | Personagem do mestre / personagem de um jogador. |
| OCR | Reconhecimento de texto em imagens. |
| Padrão seguro | O valor padrão faz um descuido esconder, não vazar. |
| pgTAP | Framework de testes em SQL para Postgres. |
| pgvector | Extensão do Postgres para vetores e busca por similaridade. |
| Preview | Ambiente temporário criado para cada Pull Request. |
| Prompt injection | Texto que tenta fazer o modelo seguir instruções que não vieram do sistema. |
| PR | Pull Request: pedido de revisão e merge de uma mudança. |
| RAG | Retrieval-Augmented Generation: buscar textos e colocá-los no prompt antes de responder. |
| Recall / recall@k | Proporção dos resultados relevantes encontrados / se o certo está entre os k primeiros. |
| Regra de três | Generalizar só depois de ver o padrão em mais de um caso concreto. |
| RLS | Row Level Security: regras no Postgres sobre quais linhas cada identidade acessa. |
| Rollback | Voltar para a versão anterior depois de um deploy com problema. |
| Runner | Máquina que executa os jobs do GitHub Actions. |
| Security invoker / definer | Função SQL que roda com as permissões de quem chama / de quem a criou. |
| Seed | Dados de teste carregados só em ambientes locais e de teste. |
| `service_role` | Chave administrativa do Supabase que ignora o RLS. |
| Smoke test | Testes rápidos que confirmam que a aplicação publicada responde. |
| Spike | Experimento técnico curto para reduzir um risco. |
| Streaming | A resposta aparece na tela enquanto é gerada. |
| Structured output | O modelo responde num formato definido por um schema. |
| Text-to-SQL | O LLM gera a consulta SQL completa a partir da pergunta. |
| Tool use | Capacidade do modelo de chamar ferramentas definidas pelo sistema. |
| `tsvector` | Texto pré-processado para a busca textual do Postgres. |
| Zod | Biblioteca de validação de schemas em TypeScript. |
