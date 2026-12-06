import { useEffect, useState, type SubmitEvent } from 'react';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { fetchMe, type Me } from './api.ts';
import { Campaigns } from './Campaigns.tsx';
import { RuleSearch } from './RuleSearch.tsx';
import { CODE_LENGTH, isCompleteCode, normalizeCode, normalizeEmail, sendCodeError, verifyCodeError } from './login.ts';

type Props = { supabase: SupabaseClient; apiUrl: string };

export function App({ supabase, apiUrl }: Props) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
    });
    return () => {
      data.subscription.unsubscribe();
    };
  }, [supabase]);

  if (session === undefined) return <p>Carregando…</p>;
  if (!session) return <LoginForm supabase={supabase} />;
  return <Home supabase={supabase} apiUrl={apiUrl} accessToken={session.access_token} />;
}

function LoginForm({ supabase }: { supabase: SupabaseClient }) {
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function sendCode() {
    setBusy(true);
    setError(null);
    setNotice(null);
    const normalized = normalizeEmail(email);
    // Cria a conta de quem ainda não tem uma: entrar e cadastrar são o mesmo fluxo (ADR-44).
    const { error: sendError } = await supabase.auth.signInWithOtp({
      email: normalized,
      options: { shouldCreateUser: true },
    });
    setBusy(false);
    const message = sendCodeError(sendError);
    if (message) {
      setError(message);
      return;
    }
    setEmail(normalized);
    setCode('');
    setStep('code');
    setNotice(`Enviamos um código para ${normalized}.`);
  }

  async function verifyCode() {
    if (!isCompleteCode(code)) {
      setError(`Digite os ${String(CODE_LENGTH)} dígitos do código.`);
      return;
    }
    setBusy(true);
    setError(null);
    const { error: verifyError } = await supabase.auth.verifyOtp({ email, token: code, type: 'email' });
    setBusy(false);
    // Em caso de sucesso, o onAuthStateChange troca a tela.
    setError(verifyCodeError(verifyError));
  }

  function onSubmit(event: SubmitEvent) {
    event.preventDefault();
    void (step === 'email' ? sendCode() : verifyCode());
  }

  return (
    <main>
      <h1>Entrar</h1>
      <form onSubmit={onSubmit}>
        {step === 'email' ? (
          <>
            <label>
              E-mail
              <input
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => { setEmail(e.target.value); }}
              />
            </label>
            <button type="submit" disabled={busy}>Enviar código</button>
          </>
        ) : (
          <>
            {notice && <p role="status">{notice}</p>}
            <label>
              Código
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                // Sem maxLength: o navegador cortaria "123 456" antes de os espaços serem removidos.
                autoFocus
                required
                value={code}
                onChange={(e) => { setCode(normalizeCode(e.target.value)); }}
              />
            </label>
            <button type="submit" disabled={busy}>Entrar</button>
            <button type="button" disabled={busy} onClick={() => void sendCode()}>Reenviar código</button>
            <button
              type="button"
              disabled={busy}
              onClick={() => { setStep('email'); setCode(''); setError(null); setNotice(null); }}
            >
              Usar outro e-mail
            </button>
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </form>
    </main>
  );
}

function Home({ supabase, apiUrl, accessToken }: { supabase: SupabaseClient; apiUrl: string; accessToken: string }) {
  const [me, setMe] = useState<Me | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    fetchMe(apiUrl, accessToken).then(
      (result) => { if (active) setMe(result); },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, [apiUrl, accessToken]);

  return (
    <main>
      {failed ? <p role="alert">Não foi possível carregar o seu perfil.</p> : <h1>Olá, {me?.displayName ?? '…'}</h1>}
      <button type="button" onClick={() => void supabase.auth.signOut()}>Sair</button>
      <Campaigns apiUrl={apiUrl} accessToken={accessToken} />
      <RuleSearch apiUrl={apiUrl} accessToken={accessToken} />
    </main>
  );
}
