import { useEffect, useState } from 'react';
import { fetchCampaigns, type Campaign } from './api.ts';
import { ROLE_LABELS } from './Campaigns.tsx';
import { CharactersPanel } from './Characters.tsx';
import { InvitePanel } from './Invites.tsx';
import { RulingsPanel } from './Rulings.tsx';
import { paths, type CampaignTab } from './router.ts';
import { SessionsPanel } from './Sessions.tsx';

type Props = { apiUrl: string; accessToken: string; campaignId: string; tab: CampaignTab };

const TAB_LABELS: Record<CampaignTab, string> = { sessoes: 'Sessões', personagens: 'Personagens', decisoes: 'Decisões', convites: 'Convites' };

type Load = { status: 'loading' } | { status: 'error' } | { status: 'ready'; campaign: Campaign | null };

/**
 * A página de uma campanha: o nome, o papel do usuário e as abas Sessões, Personagens, Decisões
 * e, para o mestre, Convites. Cada aba tem o próprio endereço, então o "voltar" do celular volta
 * para a aba anterior.
 */
export function CampaignPage({ apiUrl, accessToken, campaignId, tab }: Props) {
  const [load, setLoad] = useState<Load>({ status: 'loading' });

  useEffect(() => {
    let active = true;
    // A lista vem com o papel do usuário em cada campanha; o RLS só traz as dele.
    fetchCampaigns(apiUrl, accessToken).then(
      (campaigns) => { if (active) setLoad({ status: 'ready', campaign: campaigns.find((c) => c.id === campaignId) ?? null }); },
      () => { if (active) setLoad({ status: 'error' }); },
    );
    return () => { active = false; };
  }, [apiUrl, accessToken, campaignId]);

  const back = (
    <p className="back">
      <a href={paths.campanhas}>← Campanhas</a>
    </p>
  );

  if (load.status === 'loading') return <p className="loading">Carregando a campanha…</p>;
  if (load.status === 'error') return <>{back}<p role="alert">Não foi possível carregar a campanha.</p></>;
  if (load.campaign === null) {
    return (
      <section aria-labelledby="campanha-titulo">
        {back}
        <h1 id="campanha-titulo">Campanha não encontrada</h1>
        <p>Ela não existe, ou você não participa dela.</p>
      </section>
    );
  }

  const campaign = load.campaign;
  const isGm = campaign.role === 'gm';
  const tabs = isGm ? (['sessoes', 'personagens', 'decisoes', 'convites'] as const) : (['sessoes', 'personagens', 'decisoes'] as const);
  const common = { apiUrl, accessToken, campaignId: campaign.id, campaignName: campaign.name };

  return (
    <section aria-labelledby="campanha-titulo" className="campaign">
      {back}
      <header>
        <h1 id="campanha-titulo">{campaign.name}</h1>
        <p className="muted">
          {ROLE_LABELS[campaign.role]} · {campaign.ruleset}
        </p>
      </header>
      <nav aria-label="Seções da campanha" className="subtabs">
        {tabs.map((t) => (
          <a key={t} href={paths.campanha(campaign.id, t)} aria-current={t === tab ? 'page' : undefined}>
            {TAB_LABELS[t]}
          </a>
        ))}
      </nav>
      <div className="tab-content">
        {tab === 'sessoes' && <SessionsPanel {...common} isGm={isGm} />}
        {tab === 'personagens' && <CharactersPanel {...common} isGm={isGm} />}
        {tab === 'decisoes' && <RulingsPanel {...common} isGm={isGm} />}
        {tab === 'convites' && (isGm ? <InvitePanel {...common} /> : <p>Só o mestre convida jogadores.</p>)}
      </div>
    </section>
  );
}
