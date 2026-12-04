create policy "campaigns: membros leem"
  on public.campaigns for select to authenticated
  using (private.is_campaign_member(id));

create policy "campaigns: mestre altera"
  on public.campaigns for update to authenticated
  using (private.is_campaign_gm(id))
  with check (private.is_campaign_gm(id));

create policy "campaigns: mestre apaga"
  on public.campaigns for delete to authenticated
  using (private.is_campaign_gm(id));
