-- Estado de revisão do que nasce como proposta (eventos, resumos): nada vale antes da aprovação do
-- mestre (ADR-22, ADR-33).
create type public.review_status as enum ('proposed', 'approved', 'rejected');
