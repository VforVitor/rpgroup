-- Quem divide uma campanha vê o nome dos outros membros.
create policy "profiles: ler quem divide uma campanha"
  on public.profiles for select to authenticated
  using (private.shares_campaign_with(id));
