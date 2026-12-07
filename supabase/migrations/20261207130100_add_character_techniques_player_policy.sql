-- O jogador cria as técnicas do próprio PC (ADR-49). Como no ADR-47, ninguém edita nem apaga
-- uma técnica sozinha; elas saem junto com o personagem.
create policy "character_techniques: jogador cria no próprio PC"
  on public.character_techniques for insert to authenticated
  with check (
    private.is_campaign_member(campaign_id)
    and exists (
      select 1 from public.characters c
      where c.id = character_id
        and c.campaign_id = character_techniques.campaign_id
        and c.kind = 'pc'
        and c.owner_user_id = (select auth.uid())
    )
  );
