import { useCallback, useEffect, useState } from 'react';
import { EmptyState, Hint } from './Hint.tsx';
import {
  addParticipant,
  deleteEvent,
  deleteSummary,
  discardSuggestion,
  fetchCharacters,
  fetchRecord,
  removeParticipant,
  resolveSuggestion,
  updateEvent,
  updateSummary,
  type Character,
  type RecordEvent,
  type SessionRecord,
} from './api.ts';
import { NoteText } from './Notes.tsx';

type Props = {
  apiUrl: string;
  accessToken: string;
  campaignId: string;
  sessionId: string;
  sessionNumber: number;
  isGm: boolean;
  /** Avisa a página que algo mudou na sessão, para ela atualizar as contagens das etapas. */
  onChanged?: () => void;
};

/** Executa uma mudança da fila e recarrega o registro. */
type Run = (change: () => Promise<void>) => void;

const STATUS: Record<RecordEvent['status'], string> = { proposed: 'Proposto', approved: 'Aprovado', rejected: 'Descartado' };

function participantsText(event: RecordEvent): string {
  return event.participants.length === 0 ? '' : ` · ${event.participants.map((p) => p.name).join(', ')}`;
}

/** Um evento na fila do mestre: texto, visibilidade, aprovação, participantes e sugestões. */
function ReviewEvent({ event, characters, run, ids }: { event: RecordEvent; characters: Character[]; run: Run; ids: Ids }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [adding, setAdding] = useState('');
  const [linking, setLinking] = useState<Record<string, string>>({});
  const { apiUrl, accessToken, campaignId } = ids;
  const others = characters.filter((c) => !event.participants.some((p) => p.id === c.id));

  return (
    <li>
      {editing === null ? (
        <p>{event.description}</p>
      ) : (
        <p>
          <label>
            Texto do evento
            <textarea rows={2} maxLength={2000} value={editing} onChange={(e) => { setEditing(e.target.value); }} />
          </label>
          <button
            type="button"
            disabled={editing.trim() === ''}
            onClick={() => {
              const description = editing.trim();
              setEditing(null);
              run(() => updateEvent(apiUrl, accessToken, campaignId, event.id, { description }));
            }}
          >
            Salvar texto
          </button>
          <button type="button" onClick={() => { setEditing(null); }}>Cancelar</button>
        </p>
      )}
      {/* Os selos mostram de relance o que o mestre ainda precisa decidir. */}
      <p className="meta">
        <span className={`badge ${event.status}`}>{STATUS[event.status]}</span> ·{' '}
        <span className={`badge ${event.visibility === 'public' ? 'public' : 'hidden'}`}>
          {event.visibility === 'public' ? 'visível para os jogadores' : 'oculto dos jogadores'}
        </span>
        {event.sourceAuthor !== null && ` · da anotação de ${event.sourceAuthor}`}
      </p>
      <p>
        <label>
          <input
            type="checkbox"
            checked={event.visibility === 'public'}
            onChange={(e) => {
              const visibility = e.target.checked ? 'public' : 'gm_only';
              run(() => updateEvent(apiUrl, accessToken, campaignId, event.id, { visibility }));
            }}
          />{' '}
          Visível para os jogadores
        </label>{' '}
        {event.status === 'approved' ? (
          <button type="button" onClick={() => { run(() => updateEvent(apiUrl, accessToken, campaignId, event.id, { status: 'proposed' })); }}>
            Voltar para proposta
          </button>
        ) : (
          <button type="button" onClick={() => { run(() => updateEvent(apiUrl, accessToken, campaignId, event.id, { status: 'approved' })); }}>
            Aprovar
          </button>
        )}{' '}
        <button type="button" onClick={() => { setEditing(event.description); }}>Editar texto</button>{' '}
        {confirming ? (
          <>
            <button type="button" className="danger-confirm" onClick={() => { setConfirming(false); run(() => deleteEvent(apiUrl, accessToken, campaignId, event.id)); }}>
              Confirmar descarte
            </button>
            <button type="button" onClick={() => { setConfirming(false); }}>Cancelar</button>
          </>
        ) : (
          <button type="button" className="danger" onClick={() => { setConfirming(true); }}>Descartar</button>
        )}
      </p>

      {event.participants.length > 0 && (
        <ul aria-label="Participantes">
          {event.participants.map((p) => (
            <li key={p.id}>
              {p.name}{' '}
              <button type="button" onClick={() => { run(() => removeParticipant(apiUrl, accessToken, campaignId, event.id, p.id)); }}>
                Tirar {p.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      {others.length > 0 && (
        <p>
          <label>
            Ligar personagem
            <select value={adding} onChange={(e) => { setAdding(e.target.value); }}>
              <option value="">Escolha</option>
              {others.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={adding === ''}
            onClick={() => {
              const characterId = adding;
              setAdding('');
              run(() => addParticipant(apiUrl, accessToken, campaignId, event.id, characterId));
            }}
          >
            Ligar
          </button>
        </p>
      )}

      {event.suggestedNames.length > 0 && (
        <ul aria-label="Sugestões de NPC">
          {event.suggestedNames.map((name) => (
            <li key={name}>
              {name}{' '}
              <button type="button" onClick={() => { run(() => resolveSuggestion(apiUrl, accessToken, campaignId, event.id, name, null)); }}>
                Criar NPC {name}
              </button>{' '}
              <label>
                Ligar {name} a
                <select value={linking[name] ?? ''} onChange={(e) => { setLinking((current) => ({ ...current, [name]: e.target.value })); }}>
                  <option value="">Escolha</option>
                  {characters.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                disabled={(linking[name] ?? '') === ''}
                onClick={() => {
                  const characterId = linking[name] ?? '';
                  run(() => resolveSuggestion(apiUrl, accessToken, campaignId, event.id, name, characterId));
                }}
              >
                Ligar {name}
              </button>{' '}
              <button type="button" onClick={() => { run(() => discardSuggestion(apiUrl, accessToken, campaignId, event.id, name)); }}>
                Descartar {name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

type Ids = { apiUrl: string; accessToken: string; campaignId: string; sessionId: string };

/** O resumo na fila do mestre: editar, aprovar, voltar para proposta e descartar. */
function ReviewSummary({ summary, run, ids }: { summary: NonNullable<SessionRecord['summary']>; run: Run; ids: Ids }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const { apiUrl, accessToken, campaignId, sessionId } = ids;
  return (
    <section aria-label="Resumo">
      <h4>Resumo · {STATUS[summary.status]}</h4>
      {editing === null ? (
        <NoteText content={summary.content} />
      ) : (
        <p>
          <label>
            Texto do resumo
            <textarea rows={6} maxLength={20000} value={editing} onChange={(e) => { setEditing(e.target.value); }} />
          </label>
          <button
            type="button"
            disabled={editing.trim() === ''}
            onClick={() => {
              const content = editing.trim();
              setEditing(null);
              run(() => updateSummary(apiUrl, accessToken, campaignId, sessionId, { content }));
            }}
          >
            Salvar resumo
          </button>
          <button type="button" onClick={() => { setEditing(null); }}>Cancelar</button>
        </p>
      )}
      <p>
        {summary.status === 'approved' ? (
          <button type="button" onClick={() => { run(() => updateSummary(apiUrl, accessToken, campaignId, sessionId, { status: 'proposed' })); }}>
            Voltar resumo para proposta
          </button>
        ) : (
          <button type="button" onClick={() => { run(() => updateSummary(apiUrl, accessToken, campaignId, sessionId, { status: 'approved' })); }}>
            Aprovar resumo
          </button>
        )}{' '}
        <button type="button" onClick={() => { setEditing(summary.content); }}>Editar resumo</button>{' '}
        {confirming ? (
          <>
            <button type="button" className="danger-confirm" onClick={() => { setConfirming(false); run(() => deleteSummary(apiUrl, accessToken, campaignId, sessionId)); }}>
              Confirmar descarte do resumo
            </button>
            <button type="button" onClick={() => { setConfirming(false); }}>Cancelar</button>
          </>
        ) : (
          <button type="button" className="danger" onClick={() => { setConfirming(true); }}>Descartar resumo</button>
        )}
      </p>
    </section>
  );
}

/**
 * O registro de uma sessão (Fase 3, passo 3f). O jogador lê o resumo aprovado e os eventos
 * aprovados e públicos, para chegar à próxima sessão sabendo onde a história parou. O mestre vê a
 * fila de aprovação: as propostas primeiro, depois o que já foi aprovado. O RLS decide o que cada
 * um recebe; a tela só organiza.
 */
export function RecordView({ apiUrl, accessToken, campaignId, sessionId, sessionNumber, isGm, onChanged }: Props) {
  const [record, setRecord] = useState<SessionRecord | null>(null);
  const [characters, setCharacters] = useState<Character[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [loaded, list] = await Promise.all([
      fetchRecord(apiUrl, accessToken, campaignId, sessionId),
      isGm ? fetchCharacters(apiUrl, accessToken, campaignId) : Promise.resolve([]),
    ]);
    setRecord(loaded);
    setCharacters(list);
  }, [apiUrl, accessToken, campaignId, sessionId, isGm]);

  useEffect(() => {
    load().catch(() => { setError('Não foi possível carregar o registro da sessão.'); });
  }, [load]);

  const run: Run = (change) => {
    setBusy(true);
    setError(null);
    change()
      .then(load)
      .then(() => onChanged?.())
      .catch(() => { setError('Não foi possível salvar a mudança. Recarregue e tente de novo.'); })
      .finally(() => { setBusy(false); });
  };

  const ids = { apiUrl, accessToken, campaignId, sessionId };
  const label = `Registro da sessão ${String(sessionNumber)}`;

  if (record === null) {
    return <div role="group" aria-label={label}>{error ? <p role="alert">{error}</p> : <p>Carregando o registro…</p>}</div>;
  }

  if (!isGm) {
    return (
      <div role="group" aria-label={label}>
        {record.summary === null && record.events.length === 0 && (
          <EmptyState icon="record" title="O mestre ainda não aprovou nada">
            Nada registrado ainda nesta sessão.
          </EmptyState>
        )}
        {record.summary !== null && (
          <section aria-label="Resumo">
            <h4>Resumo</h4>
            <NoteText content={record.summary.content} />
          </section>
        )}
        {record.events.length > 0 && (
          <ol aria-label="Eventos">
            {record.events.map((event) => (
              <li key={event.id}>
                {event.description}
                {participantsText(event)}
              </li>
            ))}
          </ol>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    );
  }

  const proposed = record.events.filter((e) => e.status !== 'approved');
  const approved = record.events.filter((e) => e.status === 'approved');
  return (
    <div role="group" aria-label={label} aria-busy={busy}>
      <p className="note">Nada daqui aparece para os jogadores antes de você aprovar. Um evento aprovado aparece só se estiver visível para eles.</p>
      <Hint id="registro-mestre" help="revisar-e-aprovar-fila-de-aprovacao">
        Marque “Visível para os jogadores” antes de aprovar o que eles podem saber. Um segredo pode ficar aprovado e oculto.
      </Hint>
      {record.summary === null ? <p>Esta sessão ainda não tem resumo.</p> : <ReviewSummary summary={record.summary} run={run} ids={ids} />}
      {proposed.length === 0 && approved.length === 0 && (
        <EmptyState icon="notes" title="Extraia os eventos das anotações">
          Nenhum evento nesta sessão.
        </EmptyState>
      )}
      {proposed.length > 0 && (
        <>
          <h4>Propostas</h4>
          <ol aria-label="Propostas">
            {proposed.map((event) => (
              <ReviewEvent key={event.id} event={event} characters={characters} run={run} ids={ids} />
            ))}
          </ol>
        </>
      )}
      {approved.length > 0 && (
        <>
          <h4>Aprovados</h4>
          <ol aria-label="Aprovados">
            {approved.map((event) => (
              <ReviewEvent key={event.id} event={event} characters={characters} run={run} ids={ids} />
            ))}
          </ol>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
