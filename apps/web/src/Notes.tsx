import { useEffect, useState, type SubmitEvent } from 'react';
import { createNote, deleteNote, fetchNotes, type Note } from './api.ts';

type Props = { apiUrl: string; accessToken: string; campaignId: string; sessionId: string; sessionNumber: number; isGm: boolean };

/** O mesmo limite da tabela e da API. */
const MAX_NOTE_LENGTH = 20000;

/** O texto da anotação com as quebras de linha de quem escreveu, sempre como texto. */
function NoteText({ content }: { content: string }) {
  const lines = content.split('\n');
  return (
    <p>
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

/**
 * As anotações de uma sessão (ADR-53). Qualquer membro envia a sua. O jogador vê e apaga só as
 * que enviou; o mestre vê e apaga todas. Não há edição: quem errou apaga e envia de novo.
 */
export function NotesView({ apiUrl, accessToken, campaignId, sessionId, sessionNumber, isGm }: Props) {
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [content, setContent] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);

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
      <p>{isGm ? 'Você vê as anotações de todos os membros.' : 'Sua anotação fica visível só para você e para o mestre.'}</p>
      {notes && notes.length === 0 && (
        <p>{isGm ? 'Nenhuma anotação desta sessão ainda.' : 'Você ainda não enviou anotações desta sessão.'}</p>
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
                      <button type="button" onClick={() => void remove(note.id)}>Confirmar exclusão</button>
                      <button type="button" onClick={() => { setConfirming(null); }}>Cancelar</button>
                    </>
                  ) : (
                    <>
                      {' '}
                      <button type="button" onClick={() => { setConfirming(note.id); }}>Excluir</button>
                    </>
                  ))}
              </p>
              <NoteText content={note.content} />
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
