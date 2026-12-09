import { useEffect, useState, type SubmitEvent } from 'react';
import { createSession, deleteSession, fetchSessions, type Session } from './api.ts';
import { EmptyState, Hint } from './Hint.tsx';
import { Icon } from './icons.tsx';
import { paths } from './router.ts';

type Props = { apiUrl: string; accessToken: string; campaignId: string; campaignName: string; isGm: boolean };

/** "1 anotação", "3 anotações". */
export function plural(count: number, one: string, many: string): string {
  return `${String(count)} ${count === 1 ? one : many}`;
}

/** "2026-11-21" como "21/11/2026", sem passar por fuso horário. */
export function formatDate(iso: string): string {
  const [year, month, day] = iso.split('-');
  return `${day ?? ''}/${month ?? ''}/${year ?? ''}`;
}

/**
 * As sessões de uma campanha. Todos os membros veem o registro aprovado e enviam anotações
 * (ADR-53); só o mestre cria e exclui sessões e revisa as propostas.
 */
export function SessionsPanel({ apiUrl, accessToken, campaignId, campaignName, isGm }: Props) {
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [number, setNumber] = useState('');
  const [playedOn, setPlayedOn] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);

  // O número sugerido é o seguinte ao da sessão mais recente.
  function show(list: Session[]) {
    setSessions(list);
    setNumber(String((list[0]?.number ?? 0) + 1));
  }

  useEffect(() => {
    let active = true;
    fetchSessions(apiUrl, accessToken, campaignId).then(
      (list) => { if (active) show(list); },
      () => { if (active) setError('Não foi possível carregar as sessões.'); },
    );
    return () => { active = false; };
  }, [apiUrl, accessToken, campaignId]);

  async function create() {
    setBusy(true);
    setError(null);
    const result = await createSession(apiUrl, accessToken, campaignId, { number: Number(number), playedOn: playedOn === '' ? null : playedOn })
      .catch(() => ({ error: 'failed' as const }));
    if ('error' in result) {
      setError(result.error === 'number_taken' ? `Já existe a sessão ${number} nesta campanha.` : 'Não foi possível criar a sessão.');
    } else {
      setPlayedOn('');
      show(await fetchSessions(apiUrl, accessToken, campaignId));
    }
    setBusy(false);
  }

  function onSubmit(event: SubmitEvent) {
    event.preventDefault();
    if (!/^\d+$/.test(number) || Number(number) < 1 || busy) return;
    void create();
  }

  async function remove(sessionId: string) {
    setConfirming(null);
    try {
      await deleteSession(apiUrl, accessToken, campaignId, sessionId);
      show(await fetchSessions(apiUrl, accessToken, campaignId));
    } catch {
      setError('Não foi possível excluir a sessão.');
    }
  }

  return (
    <div role="group" aria-label={`Sessões de ${campaignName}`}>
      {isGm ? (
        <Hint id="sessoes-mestre" help="sessoes">
          Crie a sessão do dia: é nela que entram as anotações da mesa e o registro do que aconteceu.
        </Hint>
      ) : (
        <Hint id="sessoes-jogador" help="enviar-as-suas-anotacoes-da-sessao">
          Abra uma sessão para enviar as suas anotações e ler o que o mestre aprovou.
        </Hint>
      )}
      {sessions && sessions.length === 0 && (
        <EmptyState icon="sessions" title={isGm ? 'Crie a primeira sessão' : 'Nenhuma sessão ainda'}>
          Nenhuma sessão registrada ainda.
        </EmptyState>
      )}
      {sessions && sessions.length > 0 && (
        <ul aria-label="Sessões">
          {sessions.map((s) => (
            <li key={s.id}>
              {/* A sessão abre a página dela, com o registro e as anotações. */}
              <a href={paths.sessao(campaignId, s.id)}>
                <Icon name="sessions" />
                <span>
                  Sessão {s.number}
                  {s.playedOn ? ` · ${formatDate(s.playedOn)}` : ''}
                </span>
              </a>
              <SessionStatus session={s} isGm={isGm} />
              {isGm &&
                (confirming === s.id ? (
                  <>
                    {' '}
                    <button type="button" className="danger-confirm" onClick={() => void remove(s.id)}>Confirmar exclusão</button>
                    <button type="button" onClick={() => { setConfirming(null); }}>Cancelar</button>
                  </>
                ) : (
                  <>
                    {' '}
                    <button type="button" className="danger" onClick={() => { setConfirming(s.id); }}>Excluir</button>
                  </>
                ))}
            </li>
          ))}
        </ul>
      )}
      {isGm && sessions && (
        <details className="create">
          <summary>
            <Icon name="plus" size={18} />
            Nova sessão
          </summary>
        <form aria-label="Nova sessão" onSubmit={onSubmit}>
          <label>
            Número
            <input type="number" min={1} max={9999} required value={number} onChange={(e) => { setNumber(e.target.value); }} />
          </label>
          <label>
            Data em que foi jogada
            <input type="date" value={playedOn} onChange={(e) => { setPlayedOn(e.target.value); }} />
          </label>
          <button type="submit" disabled={busy}>Criar sessão</button>
        </form>
        </details>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

/**
 * O que há na sessão para quem olha. O mestre vê o que espera aprovação; o jogador, o que enviou e
 * o que já pode ler. As contagens chegam filtradas pelo RLS.
 */
function SessionStatus({ session, isGm }: { session: Session; isGm: boolean }) {
  const { notes, pending, approved } = session;
  return (
    <span className="session-status">
      {isGm && pending > 0 && <span className="badge proposed">{plural(pending, 'pendente', 'pendentes')}</span>}
      {isGm && pending === 0 && approved > 0 && <span className="badge approved">em dia</span>}
      {!isGm && approved > 0 && <span className="badge public">{plural(approved, 'evento', 'eventos')}</span>}
      {notes > 0 && <span className="meta">{isGm ? plural(notes, 'anotação', 'anotações') : `você enviou ${String(notes)}`}</span>}
    </span>
  );
}
