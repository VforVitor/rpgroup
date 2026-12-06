-- Configuração da busca textual em português que ignora acentos (ADR-46).
-- Copia a 'portuguese' e tira os acentos das palavras antes de reduzi-las ao radical. As palavras
-- só com letras ASCII (asciiword) não têm acento e seguem direto para o radical.
create text search configuration public.portuguese_unaccent (copy = pg_catalog.portuguese);

alter text search configuration public.portuguese_unaccent
  alter mapping for hword, hword_part, word with extensions.unaccent, pg_catalog.portuguese_stem;
