create policy "campaign_members: membros leem"
  on public.campaign_members for select to authenticated
  using (private.is_campaign_member(campaign_id));

create policy "campaign_members: mestre adiciona"
  on public.campaign_members for insert to authenticated
  with check (private.is_campaign_gm(campaign_id));

create policy "campaign_members: mestre altera"
  on public.campaign_members for update to authenticated
  using (private.is_campaign_gm(campaign_id))
  with check (private.is_campaign_gm(campaign_id));

create policy "campaign_members: mestre remove"
  on public.campaign_members for delete to authenticated
  using (private.is_campaign_gm(campaign_id));
