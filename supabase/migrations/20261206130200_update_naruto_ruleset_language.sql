-- O Shinobi no Sho passa a buscar sem diferença de acentos (ADR-27, ADR-46).
-- A chave estrangeira (ruleset_id, language) de rule_entries tem on update cascade: o idioma de
-- cada entrada acompanha o do sistema, e a coluna gerada search é recalculada.
update public.rulesets
set language = 'public.portuguese_unaccent'
where name = 'Naruto Shinobi no Sho';
