import { useEffect, useState, type SubmitEvent } from 'react';
import { EmptyState, Hint } from './Hint.tsx';
import { createNote, deleteNote, extractNote, fetchNotes, type ExtractFailure, type Extracted, type Note } from './api.ts';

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

/** O mesmo limite da tabela e da API. */
const MAX_NOTE_LENGTH = 20000;

/** O texto da anotação com as quebras de linha de quem escreveu, sempre como texto. */
export function NoteText({ content }: { content: string }) {
  const lines = content.split('\n');
  return (
    <p className="reading">
      {lines.map((line, index) => (
        // As linhas não mudam de lugar (a anotação não é editada), então o índice serve de chave.
        <span key={index}>
          {index > 0 && <br />}
          {line}
        </span>
      ))}
    </p>
  );
}

const EXTRACT_FAILURES: Record<ExtractFailure, string> = {
  not_configured: 'A extração não está configurada neste ambiente.',
  provider_limit: 'O limite diário do provedor acabou. Tente de novo depois da meia-noite UTC (21h em Brasília).',
  provider_unavailable: 'O provedor não respondeu. A anotação continua aqui; tente de novo.',
  provider_failed: 'O provedor recusou o pedido. Tente de novo.',
  invalid_output: 'A resposta do modelo veio fora do formato, e nada foi gravado. Tente de novo.',
  forbidden: 'Só o mestre extrai eventos.',
  not_found: 'Esta anotação não existe mais.',
  failed: 'Não foi possível extrair agora. Tente de novo.',
};

const SUMMARY_OUTCOMES: Record<Extracted['summary'], string | null> = {
  created: 'Resumo da sessão proposto.',
  replaced: 'O resumo proposto da sessão foi substituído pelo novo.',
  kept_approved: 'O resumo da sessão já estava aprovado e não mudou.',
  none: null,
};

/** O que a extração propôs: nada disso aparece para os jogadores antes da aprovação do mestre. */
function ExtractedView({ result }: { result: Extracted }) {
  const summary = SUMMARY_OUTCOMES[result.summary];
  return (
    <div role="status">
      <p>
        {result.events.length === 1 ? '1 evento proposto' : `${String(result.events.length)} eventos propostos`}, ocultos dos jogadores até a sua aprovação.
        {summary !== null && ` ${summary}`} Extrair de novo cria outras propostas.
      </p>
      {result.events.length > 0 && (
        <ol aria-label="Eventos propostos">
          {result.events.map((event) => (
            <li key={event.id}>
              {event.description}
              {event.participants.length > 0 && <> · Participantes: {event.participants.join(', ')}</>}
              {event.suggestedNames.length > 0 && <> · Sugestões de NPC: {event.suggestedNames.join(', ')}</>}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/**
 * As anotações de uma sessão (ADR-53). Qualquer membro envia a sua. O jogador vê e apaga só as
 * que enviou; o mestre vê e apaga todas. Não há edição: quem errou apaga e envia de novo. O mestre
 * pede a extração de uma anotação (ADR-52), e o que ela propõe espera a aprovação dele.
 */
export function NotesView({ apiUrl, accessToken, campaignId, sessionId, sessionNumber, isGm, onChanged }: Props) {
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [content, setContent] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  // Uma extração por vez: cada uma gasta a cota do plano gratuito do provedor.
  const [extracting, setExtracting] = useState<string | null>(null);
  const [extracted, setExtracted] = useState<Record<string, Extracted | { error: ExtractFailure }>>({});

  useEffect(() => {
    let active = true;
    fetchNotes(apiUrl, accessToken, campaignId, sessionId).then(
      (list) => { if (active) setNotes(list); },
      () => { if (active) setError('Não foi possível carregar as anotações.'); },
    );
    return () => { active = false; };
  }, [apiUrl, accessToken, campaignId, sessionId]);

  async function reload() {
    setNotes(await fetchNotes(apiUrl, accessToken, campaignId, sessionId));
    onChanged?.();
  }

  async function send() {
    setBusy(true);
    setError(null);
    setSent(false);
    const result = await createNote(apiUrl, accessToken, campaignId, sessionId, content.trim()).catch(() => ({ error: 'failed' as const }));
    if ('error' in result) {
      setError(
        result.error === 'forbidden'
          ? 'Você não pode enviar anotações nesta campanha.'
          : result.error === 'not_found'
            ? 'Esta sessão não existe mais.'
            : 'Não foi possível enviar a anotação. Tente de novo.',
      );
    } else {
      setContent('');
      setSent(true);
      await reload().catch(() => { setError('Não foi possível carregar as anotações.'); });
    }
    setBusy(false);
  }

  function onSubmit(event: SubmitEvent) {
    event.preventDefault();
    if (content.trim() === '' || busy) return;
    void send();
  }

  async function extract(noteId: string) {
    setExtracting(noteId);
    const result = await extractNote(apiUrl, accessToken, campaignId, noteId).catch(() => ({ error: 'failed' as const }));
    setExtracted((current) => ({ ...current, [noteId]: result }));
    setExtracting(null);
    if (!('error' in result)) onChanged?.();
  }

  async function remove(noteId: string) {
    setConfirming(null);
    setSent(false);
    try {
      await deleteNote(apiUrl, accessToken, campaignId, noteId);
      await reload();
    } catch {
      setError('Não foi possível excluir a anotação.');
    }
  }

  return (
    <div role="group" aria-label={`Anotações da sessão ${String(sessionNumber)}`}>
      <p className="note">{isGm ? 'Você vê as anotações de todos os membros.' : 'Sua anotação fica visível só para você e para o mestre.'}</p>
      {isGm ? (
        <Hint id="anotacoes-mestre" help="registrar-a-sessao-a-partir-das-anotacoes">
          “Extrair eventos” lê a anotação e propõe os eventos e um resumo. Tudo vai para a fila do Registro, para você aprovar.
        </Hint>
      ) : (
        <Hint id="anotacoes-jogador" help="enviar-as-suas-anotacoes-da-sessao">
          Escreva o que lembrar da sessão, do seu jeito. O mestre usa as anotações para montar o registro.
        </Hint>
      )}
      {notes && notes.length === 0 && (
        <EmptyState icon="notes" title={isGm ? 'Nenhuma anotação ainda' : 'Envie a sua primeira anotação'}>
          {isGm ? 'Nenhuma anotação desta sessão ainda.' : 'Você ainda não enviou anotações desta sessão.'}
        </EmptyState>
      )}
      {notes && notes.length > 0 && (
        <ul aria-label={`Anotações enviadas na sessão ${String(sessionNumber)}`}>
          {notes.map((note) => (
            <li key={note.id}>
              <p>
                {note.mine ? 'Você' : (note.author ?? 'Alguém')} · {new Date(note.createdAt).toLocaleDateString('pt-BR')}
                {(note.mine || isGm) &&
                  (confirming === note.id ? (
                    <>
                      {' '}
                      <button type="button" className="danger-confirm" onClick={() => void remove(note.id)}>Confirmar exclusão</button>
                      <button type="button" onClick={() => { setConfirming(null); }}>Cancelar</button>
                    </>
                  ) : (
                    <>
                      {' '}
                      <button type="button" className="danger" onClick={() => { setConfirming(note.id); }}>Excluir</button>
                    </>
                  ))}
              </p>
              <NoteText content={note.content} />
              {isGm && (
                <p>
                  <button type="button" disabled={extracting !== null} onClick={() => void extract(note.id)}>
                    Extrair eventos
                  </button>
                  {extracting === note.id && ' Extraindo… pode levar até um minuto.'}
                </p>
              )}
              {(() => {
                const result = extracted[note.id];
                if (result === undefined) return null;
                if ('error' in result) return <p role="alert">{EXTRACT_FAILURES[result.error]}</p>;
                return <ExtractedView result={result} />;
              })()}
            </li>
          ))}
        </ul>
      )}
      <form aria-label={`Nova anotação da sessão ${String(sessionNumber)}`} onSubmit={onSubmit}>
        <label>
          Sua anotação
          <textarea
            rows={6}
            required
            maxLength={MAX_NOTE_LENGTH}
            value={content}
            onChange={(e) => {
              setContent(e.target.value);
              setSent(false);
            }}
          />
        </label>
        <button type="submit" disabled={busy}>Enviar anotação</button>
      </form>
      {sent && <p role="status">Anotação enviada.</p>}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
