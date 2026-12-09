import { useEffect, useState } from 'react';
import { fetchCampaigns, fetchSessions, type Campaign, type Session } from './api.ts';
import { NotesView } from './Notes.tsx';
import { paths, type SessionTab } from './router.ts';
import { RecordView } from './SessionRecord.tsx';
import { formatDate } from './Sessions.tsx';

type Props = { apiUrl: string; accessToken: string; campaignId: string; sessionId: string; tab: SessionTab };

const TAB_LABELS: Record<SessionTab, string> = { registro: 'Registro', anotacoes: 'Anotações' };

type Load =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; campaign: Campaign | null; session: Session | null };

/**
 * A página de uma sessão: o registro (o resumo e os eventos aprovados para o jogador, a fila de
 * aprovação para o mestre) e as anotações. Cada aba tem o próprio endereço.
 */
export function SessionPage({ apiUrl, accessToken, campaignId, sessionId, tab }: Props) {
  const [load, setLoad] = useState<Load>({ status: 'loading' });

  useEffect(() => {
    let active = true;
    // O papel do usuário vem da lista de campanhas; a sessão, da lista de sessões (RLS).
    Promise.all([fetchCampaigns(apiUrl, accessToken), fetchSessions(apiUrl, accessToken, campaignId)]).then(
      ([campaigns, sessions]) => {
        if (!active) return;
        setLoad({
          status: 'ready',
          campaign: campaigns.find((c) => c.id === campaignId) ?? null,
          session: sessions.find((s) => s.id === sessionId) ?? null,
        });
      },
      () => { if (active) setLoad({ status: 'error' }); },
    );
    return () => { active = false; };
  }, [apiUrl, accessToken, campaignId, sessionId]);

  if (load.status === 'loading') return <p className="loading">Carregando a sessão…</p>;

  const back = (
    <p className="back">
      <a href={paths.campanha(campaignId)}>← {load.status === 'ready' && load.campaign ? load.campaign.name : 'Sessões'}</a>
    </p>
  );

  if (load.status === 'error') return <>{back}<p role="alert">Não foi possível carregar a sessão.</p></>;
  if (load.campaign === null || load.session === null) {
    return (
      <section aria-labelledby="sessao-titulo">
        {back}
        <h1 id="sessao-titulo">Sessão não encontrada</h1>
        <p>Ela não existe, ou você não participa da campanha dela.</p>
      </section>
    );
  }

  const { campaign, session } = load;
  const common = { apiUrl, accessToken, campaignId, sessionId, sessionNumber: session.number, isGm: campaign.role === 'gm' };

  return (
    <section aria-labelledby="sessao-titulo" className="campaign">
      {back}
      <header>
        <h1 id="sessao-titulo">Sessão {session.number}</h1>
        <p className="muted">
          {campaign.name}
          {session.playedOn ? ` · jogada em ${formatDate(session.playedOn)}` : ''}
        </p>
      </header>
      <nav aria-label="Seções da sessão" className="subtabs">
        {(['registro', 'anotacoes'] as const).map((t) => (
          <a key={t} href={paths.sessao(campaignId, sessionId, t)} aria-current={t === tab ? 'page' : undefined}>
            {TAB_LABELS[t]}
          </a>
        ))}
      </nav>
      <div className="tab-content">
        {tab === 'registro' && <RecordView {...common} />}
        {tab === 'anotacoes' && <NotesView {...common} />}
      </div>
    </section>
  );
}
