-- Alvo da chave composta das decisões do mestre (ADR-42): com ela, o banco garante que a entrada do
-- livro ligada a uma decisão é do sistema de regras da campanha.
alter table public.campaigns
  add constraint campaigns_id_ruleset_id_key unique (id, ruleset_id);
