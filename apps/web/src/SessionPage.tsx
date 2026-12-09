import { useCallback, useEffect, useState } from 'react';
import { fetchCampaigns, fetchSessions, type Campaign, type Session } from './api.ts';
import { Icon, type IconName } from './icons.tsx';
import { NotesView } from './Notes.tsx';
import { paths, type SessionTab } from './router.ts';
import { RecordView } from './SessionRecord.tsx';
import { formatDate, plural } from './Sessions.tsx';

type Props = { apiUrl: string; accessToken: string; campaignId: string; sessionId: string; tab: SessionTab };

const TAB_LABELS: Record<SessionTab, string> = { registro: 'Registro', anotacoes: 'Anotações' };
const TAB_ICONS: Record<SessionTab, IconName> = { registro: 'record', anotacoes: 'notes' };

type Step = { label: string; detail: string; tab: SessionTab | null; done: boolean };
type Counts = Pick<Session, 'notes' | 'pending' | 'approved'>;

/**
 * O caminho de uma sessão, do ponto de vista de quem olha: as anotações viram propostas, o mestre
 * aprova, e só o aprovado e visível chega aos jogadores. A etapa da aba aberta fica marcada, e as
 * contagens da sessão (já filtradas pelo RLS na API) dizem o que está feito.
 */
export function stepsFor(role: 'gm' | 'player', { notes, pending, approved }: Counts): Step[] {
  if (role === 'gm') {
    return [
      { label: 'Anotações', detail: notes > 0 ? plural(notes, 'anotação', 'anotações') : 'Ainda nenhuma', tab: 'anotacoes', done: notes > 0 },
      {
        label: 'Aprovar',
        detail: pending > 0 ? plural(pending, 'pendente', 'pendentes') : approved > 0 ? 'Fila em dia' : 'Nada na fila',
        tab: 'registro',
        done: pending === 0 && approved > 0,
      },
      { label: 'Jogadores veem', detail: 'Só o aprovado e visível', tab: null, done: false },
    ];
  }
  return [
    { label: 'Anotar', detail: notes > 0 ? `Você enviou ${plural(notes, 'anotação', 'anotações')}` : 'Envie o que lembrar', tab: 'anotacoes', done: notes > 0 },
    { label: 'Mestre aprova', detail: 'Nada aparece antes', tab: null, done: approved > 0 },
    { label: 'Ler o registro', detail: approved > 0 ? plural(approved, 'evento', 'eventos') : 'Ainda nada aprovado', tab: 'registro', done: false },
  ];
}

type StepsProps = { role: 'gm' | 'player'; counts: Counts; tab: SessionTab; href: (t: SessionTab) => string };

function SessionSteps({ role, counts, tab, href }: StepsProps) {
  return (
    <ol aria-label="Etapas da sessão" className="steps">
      {stepsFor(role, counts).map((step, index) => {
        const current = step.tab === tab;
        const content = (
          <>
            <span className="step-number">
              {step.done ? <Icon name="check" size={14} /> : index + 1}
              {step.done && <span className="visually-hidden">Feito: </span>}
            </span>
            <span>
              <strong>{step.label}</strong>
              <span className="step-detail">{step.detail}</span>
            </span>
          </>
        );
        return (
          <li
            key={step.label}
            className={[current ? 'current' : '', step.done ? 'done' : ''].filter(Boolean).join(' ') || undefined}
            aria-current={current ? 'step' : undefined}
          >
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

  // Depois de uma anotação, extração ou aprovação, as contagens das etapas mudam: busca de novo.
  const refreshCounts = useCallback(() => {
    fetchSessions(apiUrl, accessToken, campaignId).then(
      (sessions) => {
        const updated = sessions.find((s) => s.id === sessionId);
        setLoad((current) => (current.status === 'ready' && updated ? { ...current, session: updated } : current));
      },
      () => {
        // As etapas ficam como estavam; o resto da página não depende disso.
      },
    );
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
  const common = { apiUrl, accessToken, campaignId, sessionId, sessionNumber: session.number, isGm: campaign.role === 'gm', onChanged: refreshCounts };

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
      <SessionSteps role={campaign.role} counts={session} tab={tab} href={(t) => paths.sessao(campaignId, sessionId, t)} />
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
