-- O jogador cria e apaga o próprio PC (ADR-49, que amplia o ADR-47 para os jogadores).
-- Só PC, só com ele mesmo como dono, e só numa campanha de que ele participa. PC é sempre
-- público (restrição characters_only_npc_hidden). Ninguém edita: a regra do ADR-47 continua.
create policy "characters: jogador cria o próprio PC"
  on public.characters for insert to authenticated
  with check (
    kind = 'pc'
    and owner_user_id = (select auth.uid())
    and private.is_campaign_member(campaign_id)
  );

create policy "characters: jogador apaga o próprio PC"
  on public.characters for delete to authenticated
  using (
    kind = 'pc'
    and owner_user_id = (select auth.uid())
    and private.is_campaign_member(campaign_id)
  );
