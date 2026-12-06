-- Tipo do personagem: PC (de um jogador) ou NPC (controlado pelo mestre).
create type public.character_kind as enum ('pc', 'npc');

-- Visibilidade do conteúdo da campanha. 'gm_only' é visto só pelo mestre (ADR-08).
create type public.visibility as enum ('public', 'gm_only');
