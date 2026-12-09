import { useEffect, useState, type SubmitEvent } from 'react';
import { createCampaign, fetchCampaigns, fetchRulesets, type Campaign, type Ruleset } from './api.ts';
import { EmptyState, Hint } from './Hint.tsx';
import { Avatar, Icon } from './icons.tsx';
import { JoinCampaign } from './Invites.tsx';
import { paths } from './router.ts';

export const ROLE_LABELS: Record<Campaign['role'], string> = { gm: 'Mestre', player: 'Jogador' };

type Load =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; campaigns: Campaign[]; rulesets: Ruleset[] };

type Create = { status: 'idle' } | { status: 'saving' } | { status: 'created'; id: string; name: string } | { status: 'error' };

/**
 * As campanhas do usuário, cada uma com o link para a página dela, a entrada por código de convite
 * e a criação de uma nova, com ele como mestre (ADR-43). O livro de um sistema só aparece na busca
 * para quem participa de uma campanha dele.
 */
export function Campaigns({ apiUrl, accessToken }: { apiUrl: string; accessToken: string }) {
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [name, setName] = useState('');
  const [rulesetId, setRulesetId] = useState('');
  const [create, setCreate] = useState<Create>({ status: 'idle' });
  const [joined, setJoined] = useState<{ id: string; name: string } | null>(null);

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
      const id = await createCampaign(apiUrl, accessToken, { name: text, rulesetId });
      const campaigns = await fetchCampaigns(apiUrl, accessToken);
      setLoad((current) => (current.status === 'ready' ? { ...current, campaigns } : current));
      setName('');
      setCreate({ status: 'created', id, name: text });
    } catch {
      setCreate({ status: 'error' });
    }
  }

  async function onJoined(campaignId: string) {
    const campaigns = await fetchCampaigns(apiUrl, accessToken);
    setLoad((current) => (current.status === 'ready' ? { ...current, campaigns } : current));
    const name = campaigns.find((c) => c.id === campaignId)?.name;
    setJoined(name === undefined ? null : { id: campaignId, name });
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
      <h1 id="campanhas-titulo">Campanhas</h1>
      {load.campaigns.length === 0 ? (
        <EmptyState icon="campaigns" title="Comece pela sua primeira campanha">
          Você ainda não participa de nenhuma campanha. Entre com o código que o mestre mandou, ou crie uma para consultar o livro do sistema dela.
        </EmptyState>
      ) : (
        <>
          <Hint id="campanhas" help="entrar-numa-campanha">
            Cada campanha tem as sessões, os personagens e as decisões do mestre. O seu papel (mestre ou jogador) vale só nela.
          </Hint>
          <ul aria-label="Suas campanhas" className="cards">
            {load.campaigns.map((campaign) => (
              <li key={campaign.id}>
                <Avatar name={campaign.name} />
                <div>
                  <a href={paths.campanha(campaign.id)}>
                    <strong>{campaign.name}</strong>
                  </a>
                  <p>
                    <span className={`role role-${campaign.role}`}>{ROLE_LABELS[campaign.role]}</span> · {campaign.ruleset}
                  </p>
                </div>
                <Icon name="next" />
              </li>
            ))}
          </ul>
        </>
      )}
      <details className="create" open={load.campaigns.length === 0 ? true : undefined}>
        <summary>
          <Icon name="invites" size={18} />
          Entrar com um código de convite
        </summary>
      <JoinCampaign apiUrl={apiUrl} accessToken={accessToken} onJoined={onJoined} />
      </details>
      {joined !== null && (
        <p role="status">
          Você entrou na campanha “{joined.name}” como jogador. <a href={paths.campanha(joined.id)}>Abrir a campanha</a>
        </p>
      )}
      <details className="create" open={load.campaigns.length === 0 ? true : undefined}>
        <summary>
          <Icon name="plus" size={18} />
          Criar uma campanha
        </summary>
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
      </details>
      {create.status === 'created' && (
        <p role="status">
          Campanha “{create.name}” criada. Você é o mestre. <a href={paths.campanha(create.id)}>Abrir a campanha</a>
        </p>
      )}
      {create.status === 'error' && <p role="alert">Não foi possível criar a campanha. Tente de novo.</p>}
    </section>
  );
}
