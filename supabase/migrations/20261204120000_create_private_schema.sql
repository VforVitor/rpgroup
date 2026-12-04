-- Schema para funções internas do banco (auxiliares de RLS e triggers).
-- Não é exposto pela API do Supabase (ADR-43).
create schema private;

revoke all on schema private from public;

-- As políticas de RLS rodam como o usuário autenticado e precisam chamar as funções daqui.
grant usage on schema private to authenticated;
-- editada de propósito (treino do CI)
