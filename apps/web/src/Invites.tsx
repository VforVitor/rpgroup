import { useEffect, useState, type SubmitEvent } from 'react';
import { Hint } from './Hint.tsx';
import { createInvite, fetchInvites, joinCampaign, revokeInvite, type Invite, type NewInvite } from './api.ts';

const dateFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const formatDate = (iso: string) => dateFormat.format(new Date(iso));

type Props = { apiUrl: string; accessToken: string };

/**
 * Convites de uma campanha, para o mestre (ADR-50): gerar, ver os válidos e revogar. O código só
 * aparece logo depois de gerado; o banco guarda só o hash dele.
 */
export function InvitePanel({ apiUrl, accessToken, campaignId, campaignName }: Props & { campaignId: string; campaignName: string }) {
  const [invites, setInvites] = useState<Invite[] | null>(null);
  const [created, setCreated] = useState<NewInvite | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchInvites(apiUrl, accessToken, campaignId).then(
      (list) => { if (active) setInvites(list); },
      () => { if (active) setError('Não foi possível carregar os convites.'); },
    );
    return () => { active = false; };
  }, [apiUrl, accessToken, campaignId]);

  async function run(action: () => Promise<void>, message: string) {
    setBusy(true);
    setError(null);
    try {
      await action();
      setInvites(await fetchInvites(apiUrl, accessToken, campaignId));
    } catch {
      setError(message);
    } finally {
      setBusy(false);
    }
  }

  const generate = () =>
    run(async () => { setCreated(await createInvite(apiUrl, accessToken, campaignId)); }, 'Não foi possível gerar o convite.');

  const revoke = (inviteId: string) =>
    run(async () => {
      await revokeInvite(apiUrl, accessToken, campaignId, inviteId);
      if (created?.id === inviteId) setCreated(null);
    }, 'Não foi possível revogar o convite.');

  return (
    <div aria-label={`Convites de ${campaignName}`} role="group">
      <Hint id="convites" help="criar-a-campanha-e-convidar">
        O código aparece uma vez só: copie na hora e mande para os jogadores. Ele vale por 7 dias.
      </Hint>
      <button type="button" disabled={busy} onClick={() => void generate()}>Gerar convite</button>
      {created && (
        <p role="status">
          Código do convite, válido até {formatDate(created.expiresAt)}. Mande para os jogadores; ele não aparece de novo:{' '}
          <code>{created.code}</code>
        </p>
      )}
      {invites && invites.length > 0 && (
        <ul aria-label="Convites válidos">
          {invites.map((invite) => (
            <li key={invite.id}>
              Válido até {formatDate(invite.expiresAt)}{' '}
              <button type="button" className="danger" disabled={busy} onClick={() => void revoke(invite.id)}>Revogar</button>
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

/** Entrar numa campanha com o código que o mestre mandou. */
export function JoinCampaign({ apiUrl, accessToken, onJoined }: Props & { onJoined: (campaignId: string) => Promise<void> }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function join(text: string) {
    setBusy(true);
    setError(null);
    try {
      await onJoined(await joinCampaign(apiUrl, accessToken, text));
      setCode('');
    } catch {
      // Código errado, vencido ou revogado: a API não diz qual, e a tela também não.
      setError('Não foi possível entrar com esse código. Confira com o mestre.');
    } finally {
      setBusy(false);
    }
  }

  function onSubmit(event: SubmitEvent) {
    event.preventDefault();
    const text = code.trim();
    if (text === '' || busy) return;
    void join(text);
  }

  return (
    <form aria-label="Entrar com código" onSubmit={onSubmit}>
      <label>
        Código do convite
        <input type="text" required maxLength={64} autoComplete="off" spellCheck={false} value={code} onChange={(e) => { setCode(e.target.value); }} />
      </label>
      <button type="submit" disabled={busy}>Entrar</button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
