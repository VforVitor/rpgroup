import { useEffect, useState, type SubmitEvent } from 'react';
import { EmptyState, Hint } from './Hint.tsx';
import { createRuling, deleteRuling, fetchRulings, fetchSessions, searchRules, type RuleEntry, type Ruling, type Session } from './api.ts';
import { NoteText } from './Notes.tsx';
import { kindLabel } from './systems/naruto-sns.ts';

type Props = { apiUrl: string; accessToken: string; campaignId: string; campaignName: string; isGm: boolean };

type Picked = { id: string; name: string; source: string };

const FAILURES = {
  forbidden: 'Só o mestre cadastra decisões.',
  invalid_reference: 'A regra ou a sessão escolhida não é desta campanha.',
  failed: 'Não foi possível cadastrar a decisão. Tente de novo.',
} as const;

function meta(r: Ruling): string {
  const parts = [
    r.entry ? `Sobre ${r.entry.name} (${r.entry.source})` : 'Sem regra do livro ligada',
    r.sessionNumber === null ? null : `sessão ${String(r.sessionNumber)}`,
    `por ${r.createdBy ?? 'o mestre'}`,
    new Date(r.createdAt).toLocaleDateString('pt-BR'),
  ];
  return parts.filter((p) => p !== null).join(' · ');
}

/**
 * As decisões do mestre de uma campanha (ADR-35). Todos os membros leem; só o mestre cadastra e
 * apaga, sem editar. Uma decisão ligada a uma regra do livro aparece junto dela na busca, em
 * destaque e antes do texto do livro.
 */
export function RulingsPanel({ apiUrl, accessToken, campaignId, campaignName, isGm }: Props) {
  const [rulings, setRulings] = useState<Ruling[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [question, setQuestion] = useState('');
  const [ruling, setRuling] = useState('');
  const [entry, setEntry] = useState<Picked | null>(null);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<RuleEntry[] | null>(null);
  const [sessionId, setSessionId] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([fetchRulings(apiUrl, accessToken, campaignId), isGm ? fetchSessions(apiUrl, accessToken, campaignId) : Promise.resolve([])]).then(
      ([list, sessionList]) => {
        if (!active) return;
        setRulings(list);
        setSessions(sessionList);
      },
      () => { if (active) setError('Não foi possível carregar as decisões.'); },
    );
    return () => { active = false; };
  }, [apiUrl, accessToken, campaignId, isGm]);

  async function reload() {
    setRulings(await fetchRulings(apiUrl, accessToken, campaignId));
  }

  async function find() {
    const text = query.trim();
    if (text === '') return;
    try {
      setFound(await searchRules(apiUrl, accessToken, text));
    } catch {
      setFound([]);
    }
  }

  async function submit() {
    setSaving(true);
    setError(null);
    setSaved(false);
    const result = await createRuling(apiUrl, accessToken, campaignId, {
      question: question.trim(),
      ruling: ruling.trim(),
      entryId: entry?.id ?? null,
      sessionId: sessionId === '' ? null : sessionId,
    }).catch(() => ({ error: 'failed' as const }));
    if ('error' in result) {
      setError(FAILURES[result.error]);
    } else {
      setQuestion('');
      setRuling('');
      setEntry(null);
      setFound(null);
      setQuery('');
      setSessionId('');
      setSaved(true);
      await reload().catch(() => { setError('Não foi possível carregar as decisões.'); });
    }
    setSaving(false);
  }

  function onSubmit(event: SubmitEvent) {
    event.preventDefault();
    if (question.trim() === '' || ruling.trim() === '' || saving) return;
    void submit();
  }

  async function remove(id: string) {
    setConfirming(null);
    setSaved(false);
    try {
      await deleteRuling(apiUrl, accessToken, campaignId, id);
      await reload();
    } catch {
      setError('Não foi possível apagar a decisão.');
    }
  }

  return (
    <div role="group" aria-label={`Decisões do mestre em ${campaignName}`}>
      <p className="note">Uma decisão do mestre vale só nesta campanha e, nela, prevalece sobre o texto do livro.</p>
      {isGm && (
        <Hint id="decisoes" help="decisoes-de-regra">
          Ligue a decisão à regra do livro: ela aparece em destaque para todos quando alguém buscar essa regra.
        </Hint>
      )}
      {rulings && rulings.length === 0 && (
        <EmptyState icon="rulings" title={isGm ? 'Registre a primeira decisão' : 'Nenhuma decisão ainda'}>
          Nenhuma decisão do mestre nesta campanha.
        </EmptyState>
      )}
      {rulings && rulings.length > 0 && (
        <ul aria-label="Decisões">
          {rulings.map((r) => (
            <li key={r.id}>
              <p>
                <strong>{r.question}</strong>
              </p>
              <NoteText content={r.ruling} />
              <p>
                {meta(r)}
                {isGm &&
                  (confirming === r.id ? (
                    <>
                      {' '}
                      <button type="button" className="danger-confirm" onClick={() => void remove(r.id)}>Confirmar exclusão</button>
                      <button type="button" onClick={() => { setConfirming(null); }}>Cancelar</button>
                    </>
                  ) : (
                    <>
                      {' '}
                      <button type="button" className="danger" onClick={() => { setConfirming(r.id); }}>Excluir</button>
                    </>
                  ))}
              </p>
            </li>
          ))}
        </ul>
      )}

      {isGm && rulings && (
        <details className="create">
          <summary>Nova decisão</summary>
        <form aria-label="Nova decisão" onSubmit={onSubmit}>
          <label>
            Pergunta
            <input type="text" required maxLength={500} value={question} onChange={(e) => { setQuestion(e.target.value); setSaved(false); }} />
          </label>
          <label>
            Decisão
            <textarea rows={4} required maxLength={4000} value={ruling} onChange={(e) => { setRuling(e.target.value); setSaved(false); }} />
          </label>
          <fieldset>
            <legend>Regra do livro (opcional)</legend>
            {entry ? (
              <p>
                {entry.name} ({entry.source}){' '}
                <button type="button" onClick={() => { setEntry(null); }}>Tirar regra</button>
              </p>
            ) : (
              <>
                <label>
                  Buscar a regra no livro
                  <input
                    type="search"
                    maxLength={100}
                    value={query}
                    onChange={(e) => { setQuery(e.target.value); }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void find();
                      }
                    }}
                  />
                </label>
                <button type="button" onClick={() => void find()}>Buscar regra</button>
                {found && found.length === 0 && <p>Nenhuma entrada encontrada.</p>}
                {found && found.length > 0 && (
                  <ul aria-label="Regras encontradas">
                    {found.map((e) => (
                      <li key={e.id}>
                        {e.name} · {kindLabel(e.kind)} · {e.source}{' '}
                        <button type="button" onClick={() => { setEntry({ id: e.id, name: e.name, source: e.source }); setFound(null); }}>
                          Escolher
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </fieldset>
          <label>
            Sessão em que foi tomada
            <select value={sessionId} onChange={(e) => { setSessionId(e.target.value); }}>
              <option value="">Sem sessão</option>
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  Sessão {s.number}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" disabled={saving}>Cadastrar decisão</button>
        </form>
        </details>
      )}
      {saved && <p role="status">Decisão cadastrada.</p>}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
