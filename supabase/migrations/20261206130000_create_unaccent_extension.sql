-- Extensão que tira os acentos, para a busca achar "Lâmina" com "lamina" (ADR-46).
create extension if not exists unaccent with schema extensions;
