/**
 * Login por código (ADR-44) de ponta a ponta, contra o Supabase local:
 * pede o código, lê o e-mail no Mailpit, entra e chama a API com o JWT obtido.
 */
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { cachedJwks } from '../src/auth.ts';
import { parseEnv } from '../src/env.ts';
import { supabaseGetOwnProfile } from '../src/profiles.ts';

const env = parseEnv({ WEB_ORIGIN: 'http://localhost:5173', ...process.env });
const MAILPIT_URL = process.env.MAILPIT_URL ?? 'http://127.0.0.1:54324';
const authUrl = `${env.SUPABASE_URL}/auth/v1`;
const app = createApp({
  keys: cachedJwks(`${authUrl}/.well-known/jwks.json`),
  issuer: authUrl,
  getOwnProfile: supabaseGetOwnProfile(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY),
  webOrigin: env.WEB_ORIGIN,
});

function newClient() {
  return createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
}

type MailpitSearch = { messages: { ID: string }[] };
type MailpitMessage = { Subject: string; Text: string; HTML: string };

/** Espera o e-mail chegar no Mailpit e devolve o corpo dele. */
async function readMail(email: string): Promise<MailpitMessage> {
  const query = encodeURIComponent(`to:"${email}"`);
  for (let attempt = 0; attempt < 20; attempt++) {
    const search = (await (await fetch(`${MAILPIT_URL}/api/v1/search?query=${query}`)).json()) as MailpitSearch;
    const first = search.messages[0];
    if (first) return (await (await fetch(`${MAILPIT_URL}/api/v1/message/${first.ID}`)).json()) as MailpitMessage;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Nenhum e-mail chegou para ${email}`);
}

function extractCode(mail: MailpitMessage): string {
  const match = /\b(\d{6})\b/.exec(mail.Text);
  if (!match?.[1]) {
    // Só e-mails do Supabase local, com dados de teste: seguro mostrar o começo para diagnóstico.
    throw new Error(`Código de 6 dígitos não encontrado no e-mail "${mail.Subject}": ${mail.Text.slice(0, 300)}`);
  }
  return match[1];
}

describe('login por código com o Supabase local', () => {
  it('cria a conta, entra com o código e acessa a API', async () => {
    // E-mail novo a cada execução: também testa a criação do perfil no cadastro.
    const local = `codigo-${String(Date.now())}`;
    const email = `${local}@rpgroup.test`;
    const supabase = newClient();

    const sent = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
    expect(sent.error).toBeNull();

    const mail = await readMail(email);
    const code = extractCode(mail);
    // O e-mail traz só o código: nenhum link que um scanner possa consumir.
    expect(mail.HTML).not.toMatch(/<a\s/i);
    expect(mail.Text).not.toMatch(/https?:\/\//);

    const wrong = code === '000000' ? '111111' : '000000';
    const rejected = await supabase.auth.verifyOtp({ email, token: wrong, type: 'email' });
    expect(rejected.error).not.toBeNull();
    expect(rejected.data.session).toBeNull();

    const verified = await supabase.auth.verifyOtp({ email, token: code, type: 'email' });
    expect(verified.error).toBeNull();
    const token = verified.data.session?.access_token;
    if (!token) throw new Error('Sem sessão depois do código certo');

    const res = await app.request('/me', { headers: { Authorization: `Bearer ${token}` } });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ displayName: local });

    // O código vale uma vez só.
    const reused = await newClient().auth.verifyOtp({ email, token: code, type: 'email' });
    expect(reused.error).not.toBeNull();
    expect(reused.data.session).toBeNull();
  });

  it('não aceita o código de outro usuário', async () => {
    const stamp = String(Date.now());
    const victim = `vitima-${stamp}@rpgroup.test`;
    const attacker = `atacante-${stamp}@rpgroup.test`;
    const supabase = newClient();

    expect((await supabase.auth.signInWithOtp({ email: victim })).error).toBeNull();
    expect((await supabase.auth.signInWithOtp({ email: attacker })).error).toBeNull();
    const victimCode = extractCode(await readMail(victim));

    const crossed = await supabase.auth.verifyOtp({ email: attacker, token: victimCode, type: 'email' });
    expect(crossed.error).not.toBeNull();
    expect(crossed.data.session).toBeNull();
  });
});
