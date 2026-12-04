-- Perfil público de cada usuário autenticado.
create table public.profiles (
  id           uuid primary key references auth.users (id),
  display_name text not null check (char_length(display_name) between 1 and 80)
);

alter table public.profiles enable row level security;

revoke all on table public.profiles from anon;
-- O perfil é criado pelo trigger de cadastro; o usuário só altera o nome.
revoke insert, update, delete on table public.profiles from authenticated;
grant update (display_name) on table public.profiles to authenticated;

create policy "profiles: ler o próprio"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()));

create policy "profiles: editar o próprio"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- Cria o perfil no cadastro. security definer porque o usuário ainda não pode inserir em profiles.
create function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    left(
      coalesce(
        nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''),
        nullif(split_part(new.email, '@', 1), ''),
        'Sem nome'
      ),
      80
    )
  );
  return new;
end;
$$;

revoke all on function private.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();
