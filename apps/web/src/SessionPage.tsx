import { useEffect, useState } from 'react';
import { fetchCampaigns, fetchSessions, type Campaign, type Session } from './api.ts';
import { Icon, type IconName } from './icons.tsx';
import { NotesView } from './Notes.tsx';
import { paths, type SessionTab } from './router.ts';
import { RecordView } from './SessionRecord.tsx';
import { formatDate } from './Sessions.tsx';

type Props = { apiUrl: string; accessToken: string; campaignId: string; sessionId: string; tab: SessionTab };

const TAB_LABELS: Record<SessionTab, string> = { registro: 'Registro', anotacoes: 'Anotações' };
const TAB_ICONS: Record<SessionTab, IconName> = { registro: 'record', anotacoes: 'notes' };

type Step = { label: string; detail: string; tab: SessionTab | null };

/**
 * O caminho de uma sessão, do ponto de vista de quem olha: as anotações viram propostas, o mestre
 * aprova, e só o aprovado e visível chega aos jogadores. A etapa da aba aberta fica marcada.
 */
const STEPS: Record<'gm' | 'player', Step[]> = {
  gm: [
    { label: 'Anotações', detail: 'Extraia os eventos', tab: 'anotacoes' },
    { label: 'Aprovar', detail: 'Revise a fila', tab: 'registro' },
    { label: 'Jogadores veem', detail: 'Só o aprovado e visível', tab: null },
  ],
  player: [
    { label: 'Anotar', detail: 'Envie o que lembrar', tab: 'anotacoes' },
    { label: 'Mestre aprova', detail: 'Nada aparece antes', tab: null },
    { label: 'Ler o registro', detail: 'O que foi aprovado', tab: 'registro' },
  ],
};

function SessionSteps({ role, tab, href }: { role: 'gm' | 'player'; tab: SessionTab; href: (t: SessionTab) => string }) {
  return (
    <ol aria-label="Etapas da sessão" className="steps">
      {STEPS[role].map((step, index) => {
        const current = step.tab === tab;
        const content = (
          <>
            <span className="step-number">{index + 1}</span>
            <span>
              <strong>{step.label}</strong>
              <span className="step-detail">{step.detail}</span>
            </span>
          </>
        );
        return (
          <li key={step.label} className={current ? 'current' : undefined} aria-current={current ? 'step' : undefined}>
            {step.tab === null || current ? <div>{content}</div> : <a href={href(step.tab)}>{content}</a>}
          </li>
        );
      })}
    </ol>
  );
}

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

  const backTo = load.status === 'ready' && load.campaign ? load.campaign.name : 'Sessões';
  const back = (
    <p className="back">
      <a href={paths.campanha(campaignId)} aria-label={`Voltar para ${backTo}`}>
        <Icon name="back" size={18} />
        {backTo}
      </a>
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
      <header className="banner">
        <span className="banner-icon">
          <Icon name="sessions" size={24} />
        </span>
        <div>
          <h1 id="sessao-titulo">Sessão {session.number}</h1>
          <p className="banner-kicker">
            {campaign.name}
            {session.playedOn ? ` · jogada em ${formatDate(session.playedOn)}` : ''}
          </p>
        </div>
      </header>
      <SessionSteps role={campaign.role} tab={tab} href={(t) => paths.sessao(campaignId, sessionId, t)} />
      <nav aria-label="Seções da sessão" className="subtabs">
        {(['registro', 'anotacoes'] as const).map((t) => (
          <a key={t} href={paths.sessao(campaignId, sessionId, t)} aria-current={t === tab ? 'page' : undefined}>
            <Icon name={TAB_ICONS[t]} size={18} />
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
