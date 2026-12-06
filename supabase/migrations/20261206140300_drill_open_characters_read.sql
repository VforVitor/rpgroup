-- TREINO: não fazer merge. Tira a condição de visibilidade da leitura de personagens;
-- os testes de visibilidade do jogador precisam falhar.
drop policy "characters: mestre lê todos, jogador lê os públicos" on public.characters;

create policy "characters: membros leem"
  on public.characters for select to authenticated
  using (private.is_campaign_member(campaign_id));
