-- Alvo da FK composta (ruleset_id, language) de rule_entries: o idioma copiado para cada
-- entrada (ADR-27) fica garantido pelo banco igual ao do sistema de regras (mesma ideia do ADR-42).
alter table public.rulesets
  add constraint rulesets_id_language_key unique (id, language);
