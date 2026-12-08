import { useEffect, useState, type SubmitEvent } from 'react';
import { createCampaign, fetchCampaigns, fetchRulesets, type Campaign, type Ruleset } from './api.ts';
import { CharactersPanel } from './Characters.tsx';
import { InvitePanel, JoinCampaign } from './Invites.tsx';
import { RulingsPanel } from './Rulings.tsx';
import { SessionsPanel } from './Sessions.tsx';

const ROLE_LABELS: Record<Campaign['role'], string> = { gm: 'Mestre', player: 'Jogador' };

type Load =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; campaigns: Campaign[]; rulesets: Ruleset[] };

type Create = { status: 'idle' } | { status: 'saving' } | { status: 'created'; name: string } | { status: 'error' };

/**
 * As campanhas do usuário e a criação de uma nova, com ele como mestre (ADR-43). O livro de um
 * sistema só aparece na busca para quem participa de uma campanha dele.
 */
export function Campaigns({ apiUrl, accessToken }: { apiUrl: string; accessToken: string }) {
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [name, setName] = useState('');
  const [rulesetId, setRulesetId] = useState('');
  const [create, setCreate] = useState<Create>({ status: 'idle' });
  const [inviting, setInviting] = useState<string | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [sessionsOf, setSessionsOf] = useState<string | null>(null);
  const [rulingsOf, setRulingsOf] = useState<string | null>(null);
  const [joined, setJoined] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([fetchCampaigns(apiUrl, accessToken), fetchRulesets(apiUrl, accessToken)]).then(
      ([campaigns, rulesets]) => {
        if (!active) return;
        setLoad({ status: 'ready', campaigns, rulesets });
        setRulesetId(rulesets[0]?.id ?? '');
      },
      () => { if (active) setLoad({ status: 'error' }); },
    );
    return () => { active = false; };
  }, [apiUrl, accessToken]);

  async function submit(text: string) {
    setCreate({ status: 'saving' });
    try {
      await createCampaign(apiUrl, accessToken, { name: text, rulesetId });
      const campaigns = await fetchCampaigns(apiUrl, accessToken);
      setLoad((current) => (current.status === 'ready' ? { ...current, campaigns } : current));
      setName('');
      setCreate({ status: 'created', name: text });
    } catch {
      setCreate({ status: 'error' });
    }
  }

  async function onJoined(campaignId: string) {
    const campaigns = await fetchCampaigns(apiUrl, accessToken);
    setLoad((current) => (current.status === 'ready' ? { ...current, campaigns } : current));
    setJoined(campaigns.find((c) => c.id === campaignId)?.name ?? null);
  }

  function onSubmit(event: SubmitEvent) {
    event.preventDefault();
    const text = name.trim();
    if (text === '' || rulesetId === '' || create.status === 'saving') return;
    void submit(text);
  }

  if (load.status === 'loading') return <p>Carregando as suas campanhas…</p>;
  if (load.status === 'error') return <p role="alert">Não foi possível carregar as suas campanhas.</p>;

  return (
    <section aria-labelledby="campanhas-titulo">
      <h2 id="campanhas-titulo">Campanhas</h2>
      {load.campaigns.length === 0 ? (
        <p>Você ainda não participa de nenhuma campanha. Entre com o código que o mestre mandou, ou crie uma para consultar o livro do sistema dela.</p>
      ) : (
        <ul aria-label="Suas campanhas">
          {load.campaigns.map((campaign) => (
            <li key={campaign.id}>
              <strong>{campaign.name}</strong> · {ROLE_LABELS[campaign.role]} · {campaign.ruleset}{' '}
              <button
                type="button"
                aria-expanded={viewing === campaign.id}
                onClick={() => { setViewing(viewing === campaign.id ? null : campaign.id); }}
              >
                Personagens
              </button>{' '}
              <button
                type="button"
                aria-expanded={sessionsOf === campaign.id}
                onClick={() => { setSessionsOf(sessionsOf === campaign.id ? null : campaign.id); }}
              >
                Sessões
              </button>{' '}
              <button
                type="button"
                aria-expanded={rulingsOf === campaign.id}
                onClick={() => { setRulingsOf(rulingsOf === campaign.id ? null : campaign.id); }}
              >
                Decisões
              </button>
              {rulingsOf === campaign.id && (
                <RulingsPanel
                  apiUrl={apiUrl}
                  accessToken={accessToken}
                  campaignId={campaign.id}
                  campaignName={campaign.name}
                  isGm={campaign.role === 'gm'}
                />
              )}
              {sessionsOf === campaign.id && (
                <SessionsPanel
                  apiUrl={apiUrl}
                  accessToken={accessToken}
                  campaignId={campaign.id}
                  campaignName={campaign.name}
                  isGm={campaign.role === 'gm'}
                />
              )}
              {viewing === campaign.id && (
                <CharactersPanel
                  apiUrl={apiUrl}
                  accessToken={accessToken}
                  campaignId={campaign.id}
                  campaignName={campaign.name}
                  isGm={campaign.role === 'gm'}
                />
              )}
              {campaign.role === 'gm' && (
                <>
                  {' '}
                  <button
                    type="button"
                    aria-expanded={inviting === campaign.id}
                    onClick={() => { setInviting(inviting === campaign.id ? null : campaign.id); }}
                  >
                    Convidar jogadores
                  </button>
                  {inviting === campaign.id && (
                    <InvitePanel apiUrl={apiUrl} accessToken={accessToken} campaignId={campaign.id} campaignName={campaign.name} />
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <JoinCampaign apiUrl={apiUrl} accessToken={accessToken} onJoined={onJoined} />
      {joined !== null && <p role="status">Você entrou na campanha “{joined}” como jogador.</p>}
      <form aria-label="Nova campanha" onSubmit={onSubmit}>
        <label>
          Nome da campanha
          <input type="text" required maxLength={120} value={name} onChange={(e) => { setName(e.target.value); }} />
        </label>
        <label>
          Sistema
          <select value={rulesetId} onChange={(e) => { setRulesetId(e.target.value); }}>
            {load.rulesets.map((ruleset) => (
              <option key={ruleset.id} value={ruleset.id}>{ruleset.name}</option>
            ))}
          </select>
        </label>
        <button type="submit" disabled={create.status === 'saving' || rulesetId === ''}>Criar campanha</button>
      </form>
      {create.status === 'created' && <p role="status">Campanha “{create.name}” criada. Você é o mestre.</p>}
      {create.status === 'error' && <p role="alert">Não foi possível criar a campanha. Tente de novo.</p>}
    </section>
  );
}
