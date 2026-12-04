// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AuthChangeEvent, Session, SupabaseClient } from '@supabase/supabase-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.tsx';

const API_URL = 'http://api.test';
const ME = { id: 'a0000000-0000-4000-8000-000000000001', displayName: 'Ana' };

type Listener = (event: AuthChangeEvent, session: Session | null) => void;

function fakeSession(token = 'token-da-ana'): Session {
  return { access_token: token } as Session;
}

/** Cliente do Supabase falso: só o que a tela usa. */
function fakeSupabase(initial: Session | null, signInError: { message: string } | null = null) {
  let listener: Listener = () => undefined;
  const auth = {
    getSession: vi.fn(() => Promise.resolve({ data: { session: initial } })),
    onAuthStateChange: vi.fn((cb: Listener) => {
      listener = cb;
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    }),
    signInWithPassword: vi.fn(() => Promise.resolve({ error: signInError })),
    signOut: vi.fn(() => Promise.resolve({ error: null })),
  };
  const emit = (session: Session | null) => {
    act(() => {
      listener(session ? 'SIGNED_IN' : 'SIGNED_OUT', session);
    });
  };
  return { client: { auth } as unknown as SupabaseClient, auth, emit };
}

function stubFetch(status: number, body: unknown) {
  const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(new Response(JSON.stringify(body), { status })));
  vi.stubGlobal('fetch', fetchFn);
  return fetchFn;
}

function fillLogin(email: string, password: string) {
  fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: email } });
  fireEvent.change(screen.getByLabelText('Senha'), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('sem sessão', () => {
  it('mostra o formulário de login, com a senha mascarada', async () => {
    render(<App supabase={fakeSupabase(null).client} apiUrl={API_URL} />);

    const password = await screen.findByLabelText('Senha');
    expect(password.getAttribute('type')).toBe('password');
    expect(password.getAttribute('autocomplete')).toBe('current-password');
  });

  it('não chama a API antes do login', async () => {
    const fetchFn = stubFetch(200, ME);
    render(<App supabase={fakeSupabase(null).client} apiUrl={API_URL} />);
    await screen.findByLabelText('Senha');
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('entra com o e-mail e a senha digitados', async () => {
    const { client, auth } = fakeSupabase(null);
    render(<App supabase={client} apiUrl={API_URL} />);
    await screen.findByLabelText('Senha');

    fillLogin('ana@rpgroup.test', 'qualquer-coisa');

    await waitFor(() => {
      expect(auth.signInWithPassword).toHaveBeenCalledWith({ email: 'ana@rpgroup.test', password: 'qualquer-coisa' });
    });
  });

  it('mostra um erro genérico, sem repetir a mensagem do Supabase', async () => {
    const { client } = fakeSupabase(null, { message: 'User not found' });
    render(<App supabase={client} apiUrl={API_URL} />);
    await screen.findByLabelText('Senha');

    fillLogin('ninguem@rpgroup.test', 'errada');

    expect((await screen.findByRole('alert')).textContent).toBe('E-mail ou senha incorretos.');
    expect(document.body.textContent).not.toContain('User not found');
  });
});

describe('com sessão', () => {
  it('busca o perfil com o JWT da sessão e mostra o nome', async () => {
    const fetchFn = stubFetch(200, ME);
    render(<App supabase={fakeSupabase(fakeSession()).client} apiUrl={API_URL} />);

    expect(await screen.findByRole('heading', { name: 'Olá, Ana' })).toBeTruthy();
    expect(fetchFn).toHaveBeenCalledWith(`${API_URL}/me`, { headers: { Authorization: 'Bearer token-da-ana' } });
  });

  it('mostra o nome como texto, nunca como HTML', async () => {
    stubFetch(200, { ...ME, displayName: '<img src=x onerror="alert(1)">' });
    render(<App supabase={fakeSupabase(fakeSession()).client} apiUrl={API_URL} />);

    expect(await screen.findByRole('heading', { name: 'Olá, <img src=x onerror="alert(1)">' })).toBeTruthy();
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

    expect(await screen.findByLabelText('Senha')).toBeTruthy();
    expect(screen.queryByText('Olá, Ana')).toBeNull();
  });

  it('cancela a inscrição no Supabase ao desmontar', async () => {
    const { client, auth } = fakeSupabase(null);
    const { unmount } = render(<App supabase={client} apiUrl={API_URL} />);
    await screen.findByLabelText('Senha');

    unmount();

    const result = auth.onAuthStateChange.mock.results[0] as
      | { value: { data: { subscription: { unsubscribe: () => void } } } }
      | undefined;
    expect(result?.value.data.subscription.unsubscribe).toHaveBeenCalled();
  });
});
