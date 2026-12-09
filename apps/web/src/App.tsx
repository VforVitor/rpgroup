import { useEffect, useState, type SubmitEvent } from 'react';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { fetchMe, type Me } from './api.ts';
import { CampaignPage } from './CampaignPage.tsx';
import { Campaigns } from './Campaigns.tsx';
import { HelpPage } from './Help.tsx';
import { Icon } from './icons.tsx';
import { RuleSearch } from './RuleSearch.tsx';
import { SessionPage } from './SessionPage.tsx';
import { paths, useRoute } from './router.ts';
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

  if (session === undefined) return <p className="loading">Carregando…</p>;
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
    <main className="login">
      <p className="brand">
        <span className="brand-mark" aria-hidden="true">RP</span>
        Assistente de RPG
      </p>
      <h1>Entrar</h1>
      <p>Sem senha: enviamos um código de 6 dígitos para o seu e-mail.</p>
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

  const route = useRoute();
  // As páginas de uma campanha e de uma sessão ficam dentro da aba Campanhas.
  const section = route.page === 'campanha' || route.page === 'sessao' ? 'campanhas' : route.page;
  const current = (page: string) => (section === page ? 'page' : undefined);

  return (
    <div className="app">
      <header className="topbar">
        <p className="brand">
          <span className="brand-mark" aria-hidden="true">RP</span>
          Assistente de RPG
        </p>
        {failed ? <p role="alert">Não foi possível carregar o seu perfil.</p> : <p className="who">Olá, {me?.displayName ?? '…'}</p>}
        <button type="button" className="quiet" onClick={() => void supabase.auth.signOut()}>
          <Icon name="logout" size={18} />
          Sair
        </button>
      </header>
      {/* No celular, as abas ficam embaixo, ao alcance do polegar; em tela larga, na lateral (styles.css). */}
      <nav aria-label="Principal" className="tabs">
        <a href={paths.campanhas} aria-current={current('campanhas')}>
          <Icon name="campaigns" />
          Campanhas
        </a>
        <a href={paths.livro} aria-current={current('livro')}>
          <Icon name="book" />
          Livro
        </a>
        <a href={paths.ajuda()} aria-current={current('ajuda')}>
          <Icon name="help" />
          Ajuda
        </a>
      </nav>
      <main className="page">
        {route.page === 'campanhas' && <Campaigns apiUrl={apiUrl} accessToken={accessToken} />}
        {route.page === 'campanha' && (
          <CampaignPage apiUrl={apiUrl} accessToken={accessToken} campaignId={route.campaignId} tab={route.tab} />
        )}
        {route.page === 'sessao' && (
          <SessionPage apiUrl={apiUrl} accessToken={accessToken} campaignId={route.campaignId} sessionId={route.sessionId} tab={route.tab} />
        )}
        {route.page === 'livro' && <RuleSearch apiUrl={apiUrl} accessToken={accessToken} />}
        {route.page === 'ajuda' && <HelpPage section={route.section} />}
        {route.page === 'not_found' && (
          <section aria-labelledby="nao-encontrada">
            <h1 id="nao-encontrada">Página não encontrada</h1>
            <p>
              <a href={paths.campanhas}>Ir para as campanhas</a>
            </p>
          </section>
        )}
      </main>
    </div>
  );
}
