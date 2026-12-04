import { useEffect, useState, type SubmitEvent } from 'react';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { fetchMe, type Me } from './api.ts';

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
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: SubmitEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
    // Mensagem genérica: não revela se o e-mail existe.
    if (signInError) setError('E-mail ou senha incorretos.');
    setBusy(false);
  }

  return (
    <main>
      <h1>Entrar</h1>
      <form onSubmit={(e) => void onSubmit(e)}>
        <label>
          E-mail
          <input type="email" autoComplete="email" required value={email} onChange={(e) => { setEmail(e.target.value); }} />
        </label>
        <label>
          Senha
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => { setPassword(e.target.value); }}
          />
        </label>
        <button type="submit" disabled={busy}>Entrar</button>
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
    </main>
  );
}
