// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AuthChangeEvent, Session, SupabaseClient } from '@supabase/supabase-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.tsx';

const API_URL = 'http://api.test';
const ME = { id: 'a0000000-0000-4000-8000-000000000001', displayName: 'Ana' };

type Listener = (event: AuthChangeEvent, session: Session | null) => void;

function fakeSession(token = 'token-da-ana'): Session {
  return { access_token: token } as Session;
}

type AuthFailure = { message: string; status?: number } | null;

/** Cliente do Supabase falso: só o que a tela usa. */
function fakeSupabase(
  initial: Session | null,
  { sendError = null, verifyError = null }: { sendError?: AuthFailure; verifyError?: AuthFailure } = {},
) {
  let listener: Listener = () => undefined;
  const auth = {
    getSession: vi.fn(() => Promise.resolve({ data: { session: initial } })),
    onAuthStateChange: vi.fn((cb: Listener) => {
      listener = cb;
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    }),
    signInWithOtp: vi.fn(() => Promise.resolve({ error: sendError })),
    verifyOtp: vi.fn(() => Promise.resolve({ error: verifyError })),
    signOut: vi.fn(() => Promise.resolve({ error: null })),
  };
  const emit = (session: Session | null) => {
    act(() => {
      listener(session ? 'SIGNED_IN' : 'SIGNED_OUT', session);
    });
  };
  return { client: { auth } as unknown as SupabaseClient, auth, emit };
}

/** Responde /me com o corpo dado; as outras rotas da tela inicial respondem listas vazias. */
function stubFetch(status: number, body: unknown) {
  const fetchFn = vi.fn<typeof fetch>((input) => {
    const url = input instanceof Request ? input.url : input.toString();
    if (url.endsWith('/campaigns')) return Promise.resolve(new Response(JSON.stringify({ campaigns: [] })));
    if (url.endsWith('/rulesets')) return Promise.resolve(new Response(JSON.stringify({ rulesets: [] })));
    if (url.endsWith('/sessions')) return Promise.resolve(new Response(JSON.stringify({ sessions: [] })));
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  });
  vi.stubGlobal('fetch', fetchFn);
  return fetchFn;
}

async function requestCode(email: string) {
  fireEvent.change(await screen.findByLabelText('E-mail'), { target: { value: email } });
  fireEvent.click(screen.getByRole('button', { name: 'Enviar código' }));
}

async function enterCode(code: string) {
  fireEvent.change(await screen.findByLabelText('Código'), { target: { value: code } });
  fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.location.hash = '';
});

describe('sem sessão', () => {
  it('pede só o e-mail; não existe campo de senha', async () => {
    render(<App supabase={fakeSupabase(null).client} apiUrl={API_URL} />);

    await screen.findByLabelText('E-mail');
    expect(document.querySelector('input[type="password"]')).toBeNull();
  });

  it('não chama a API antes do login', async () => {
    const fetchFn = stubFetch(200, ME);
    render(<App supabase={fakeSupabase(null).client} apiUrl={API_URL} />);
    await screen.findByLabelText('E-mail');
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('envia o código para o e-mail normalizado, criando a conta se preciso', async () => {
    const { client, auth } = fakeSupabase(null);
    render(<App supabase={client} apiUrl={API_URL} />);

    await requestCode('  Ana@RPGroup.test ');

    expect((await screen.findByRole('status')).textContent).toBe('Enviamos um código para ana@rpgroup.test.');
    expect(auth.signInWithOtp).toHaveBeenCalledWith({
      email: 'ana@rpgroup.test',
      options: { shouldCreateUser: true },
    });
  });

  it('pede o código com foco, teclado numérico, preenchimento automático e sem cortar o que foi digitado', async () => {
    render(<App supabase={fakeSupabase(null).client} apiUrl={API_URL} />);
    await requestCode('ana@rpgroup.test');

    const input = await screen.findByLabelText('Código');
    expect(input.getAttribute('inputmode')).toBe('numeric');
    expect(input.getAttribute('autocomplete')).toBe('one-time-code');
    expect(document.activeElement).toBe(input);
    // Um limite de 6 caracteres cortaria um código digitado com espaço, como "123 456".
    expect(input.getAttribute('maxlength')).toBeNull();
  });

  it('confere o código digitado, ignorando espaços e hífen', async () => {
    const { client, auth } = fakeSupabase(null);
    render(<App supabase={client} apiUrl={API_URL} />);
    await requestCode('ana@rpgroup.test');

    await enterCode('123-456');

    await waitFor(() => {
      expect(auth.verifyOtp).toHaveBeenCalledWith({ email: 'ana@rpgroup.test', token: '123456', type: 'email' });
    });
  });

  it('não envia um código incompleto', async () => {
    const { client, auth } = fakeSupabase(null);
    render(<App supabase={client} apiUrl={API_URL} />);
    await requestCode('ana@rpgroup.test');

    await enterCode('123');

    expect((await screen.findByRole('alert')).textContent).toBe('Digite os 6 dígitos do código.');
    expect(auth.verifyOtp).not.toHaveBeenCalled();
  });

  it('mostra um erro genérico para código errado, sem repetir a mensagem do Supabase', async () => {
    const { client } = fakeSupabase(null, { verifyError: { message: 'Token has expired or is invalid', status: 403 } });
    render(<App supabase={client} apiUrl={API_URL} />);
    await requestCode('ana@rpgroup.test');

    await enterCode('000000');

    expect((await screen.findByRole('alert')).textContent).toBe('Código inválido ou expirado. Use o código do e-mail mais recente ou toque em Reenviar código.');
    expect(document.body.textContent).not.toContain('Token has expired');
  });

  it('não revela o erro do Supabase ao falhar o envio', async () => {
    const { client } = fakeSupabase(null, { sendError: { message: 'Signups not allowed for otp', status: 422 } });
    render(<App supabase={client} apiUrl={API_URL} />);

    await requestCode('ninguem@rpgroup.test');

    expect((await screen.findByRole('alert')).textContent).toBe('Não foi possível enviar o código. Tente de novo.');
    expect(document.body.textContent).not.toContain('Signups not allowed');
    expect(screen.queryByLabelText('Código')).toBeNull();
  });

  it('avisa quando o limite de tentativas é atingido', async () => {
    const { client } = fakeSupabase(null, { sendError: { message: 'email rate limit exceeded', status: 429 } });
    render(<App supabase={client} apiUrl={API_URL} />);

    await requestCode('ana@rpgroup.test');

    expect((await screen.findByRole('alert')).textContent).toBe('Muitas tentativas. Aguarde um pouco e tente de novo.');
  });

  it('reenvia o código e permite trocar o e-mail', async () => {
    const { client, auth } = fakeSupabase(null);
    render(<App supabase={client} apiUrl={API_URL} />);
    await requestCode('ana@rpgroup.test');
    await screen.findByLabelText('Código');

    fireEvent.click(screen.getByRole('button', { name: 'Reenviar código' }));
    await waitFor(() => {
      expect(auth.signInWithOtp).toHaveBeenCalledTimes(2);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Usar outro e-mail' }));
    expect(await screen.findByLabelText('E-mail')).toBeTruthy();
    expect(screen.queryByLabelText('Código')).toBeNull();
  });
});

describe('com sessão', () => {
  it('busca o perfil com o JWT da sessão e mostra o nome', async () => {
    const fetchFn = stubFetch(200, ME);
    render(<App supabase={fakeSupabase(fakeSession()).client} apiUrl={API_URL} />);

    expect(await screen.findByText('Olá, Ana')).toBeTruthy();
    expect(fetchFn).toHaveBeenCalledWith(`${API_URL}/me`, { headers: { Authorization: 'Bearer token-da-ana' } });
  });

  it('mostra o nome como texto, nunca como HTML', async () => {
    stubFetch(200, { ...ME, displayName: '<img src=x onerror="alert(1)">' });
    render(<App supabase={fakeSupabase(fakeSession()).client} apiUrl={API_URL} />);

    expect(await screen.findByText('Olá, <img src=x onerror="alert(1)">')).toBeTruthy();
    expect(document.querySelector('img')).toBeNull();
  });

  it('mostra um erro genérico quando a API recusa', async () => {
    stubFetch(401, { error: 'unauthorized' });
    render(<App supabase={fakeSupabase(fakeSession()).client} apiUrl={API_URL} />);

    expect((await screen.findByRole('alert')).textContent).toBe('Não foi possível carregar o seu perfil.');
    expect(document.body.textContent).not.toContain('unauthorized');
  });

  it('sai e volta ao formulário de login', async () => {
    stubFetch(200, ME);
    const { client, auth, emit } = fakeSupabase(fakeSession());
    render(<App supabase={client} apiUrl={API_URL} />);
    await screen.findByText('Olá, Ana');

    fireEvent.click(screen.getByRole('button', { name: 'Sair' }));
    expect(auth.signOut).toHaveBeenCalled();
    emit(null);

    expect(await screen.findByLabelText('E-mail')).toBeTruthy();
    expect(screen.queryByText('Olá, Ana')).toBeNull();
  });

  it('abre nas campanhas, com as abas Campanhas, Livro e Ajuda, e a aba atual marcada', async () => {
    stubFetch(200, ME);
    render(<App supabase={fakeSupabase(fakeSession()).client} apiUrl={API_URL} />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Campanhas' })).toBeTruthy();
    const nav = screen.getByRole('navigation', { name: 'Principal' });
    const links = within(nav).getAllByRole('link');
    expect(links.map((a) => [a.textContent, a.getAttribute('href'), a.getAttribute('aria-current')])).toEqual([
      ['Campanhas', '#/campanhas', 'page'],
      ['Livro', '#/livro', null],
      ['Ajuda', '#/ajuda', null],
    ]);
    expect(screen.queryByRole('heading', { name: 'Livro' })).toBeNull();
  });

  it('troca de tela pelo endereço, como o voltar do navegador', async () => {
    stubFetch(200, ME);
    render(<App supabase={fakeSupabase(fakeSession()).client} apiUrl={API_URL} />);
    await screen.findByRole('heading', { level: 1, name: 'Campanhas' });
    act(() => {
      window.location.hash = '#/livro';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(screen.getByRole('heading', { level: 1, name: 'Livro' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Campanhas' })).toBeNull();
    expect(within(screen.getByRole('navigation', { name: 'Principal' })).getByRole('link', { name: 'Livro' }).getAttribute('aria-current')).toBe('page');
  });

  it('na página de uma campanha, a aba Campanhas continua marcada', async () => {
    window.location.hash = '#/campanhas/c0000000-0000-4000-8000-00000000000a/decisoes';
    stubFetch(200, ME);
    render(<App supabase={fakeSupabase(fakeSession()).client} apiUrl={API_URL} />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Campanha não encontrada' })).toBeTruthy();
    expect(within(screen.getByRole('navigation', { name: 'Principal' })).getByRole('link', { name: 'Campanhas' }).getAttribute('aria-current')).toBe('page');
  });

  it('na página de uma sessão, a aba Campanhas continua marcada', async () => {
    window.location.hash = '#/campanhas/c0000000-0000-4000-8000-00000000000a/sessoes/f1000000-0000-4000-8000-000000000002/anotacoes';
    stubFetch(200, ME);
    render(<App supabase={fakeSupabase(fakeSession()).client} apiUrl={API_URL} />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Sessão não encontrada' })).toBeTruthy();
    expect(within(screen.getByRole('navigation', { name: 'Principal' })).getByRole('link', { name: 'Campanhas' }).getAttribute('aria-current')).toBe('page');
  });

  it('um endereço desconhecido mostra "Página não encontrada", com o caminho de volta', async () => {
    window.location.hash = '#/nada';
    stubFetch(200, ME);
    render(<App supabase={fakeSupabase(fakeSession()).client} apiUrl={API_URL} />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Página não encontrada' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ir para as campanhas' }).getAttribute('href')).toBe('#/campanhas');
    expect(screen.queryByRole('heading', { name: 'Livro' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Campanhas' })).toBeNull();
  });

  it('cancela a inscrição no Supabase ao desmontar', async () => {
    const { client, auth } = fakeSupabase(null);
    const { unmount } = render(<App supabase={client} apiUrl={API_URL} />);
    await screen.findByLabelText('E-mail');

    unmount();

    const result = auth.onAuthStateChange.mock.results[0] as
      | { value: { data: { subscription: { unsubscribe: () => void } } } }
      | undefined;
    expect(result?.value.data.subscription.unsubscribe).toHaveBeenCalled();
  });
});
