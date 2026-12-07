/**
 * Anotações de sessão contra o Supabase local (npx supabase start + db reset), com o seed: login
 * real e RLS real (ADR-53). As anotações criadas aqui são apagadas no fim de cada teste; as do
 * seed ficam.
 */
import { createClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import { parseEnv } from '../src/env.ts';
import { createAppFromEnv } from '../src/from-env.ts';

const env = parseEnv({ WEB_ORIGIN: 'http://localhost:5173', ...process.env });
const app = createAppFromEnv(env);

async function login(email: string) {
  const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
  const { data, error } = await supabase.auth.signInWithPassword({ email, password: 'senha-de-teste' });
  if (error) throw new Error(`Login do usuário de teste falhou: ${error.message}`);
  return data.session.access_token;
}

const call = (method: string, path: string, token: string, body?: unknown) =>
  app.request(path, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

// Do seed: Campanha A (Ana mestre; Bruno e Carla jogadores). Na sessão 2, uma anotação da Carla e
// uma do Bruno. Davi não participa de nada. Campanha B tem a sua sessão 1.
const A = '/campaigns/c0000000-0000-4000-8000-00000000000a';
const B = '/campaigns/c0000000-0000-4000-8000-00000000000b';
const CARLA_NOTE = 'd4000000-0000-4000-8000-000000000001';
const BRUNO_NOTE = 'd4000000-0000-4000-8000-000000000002';

type Notes = { notes: { id: string; content: string; author: string | null; mine: boolean }[] };

let ana: string;
let bruno: string;
let carla: string;
let davi: string;
let notesA2: string;
let sessionB1: string;

async function sessionId(base: string, token: string, number: number) {
  const { sessions } = (await (await call('GET', `${base}/sessions`, token)).json()) as { sessions: { id: string; number: number }[] };
  const found = sessions.find((s) => s.number === number);
  if (!found) throw new Error(`Sessão ${String(number)} do seed não encontrada`);
  return found.id;
}

const list = async (token: string) => ((await (await call('GET', notesA2, token)).json()) as Notes).notes;

beforeAll(async () => {
  [ana, bruno, carla, davi] = await Promise.all([
    login('ana@rpgroup.test'),
    login('bruno@rpgroup.test'),
    login('carla@rpgroup.test'),
    login('davi@rpgroup.test'),
  ]);
  notesA2 = `${A}/sessions/${await sessionId(A, carla, 2)}/notes`;
  sessionB1 = await sessionId(B, ana, 1);
});

describe('anotações de sessão com o Supabase local', () => {
  it('o jogador vê só as que enviou; a mestre vê todas, com o autor', async () => {
    expect((await list(carla)).filter((n) => n.id === CARLA_NOTE || n.id === BRUNO_NOTE)).toEqual([
      expect.objectContaining({ id: CARLA_NOTE, author: 'Carla', mine: true }),
    ]);
    expect((await list(bruno)).map((n) => n.id)).not.toContain(CARLA_NOTE);
    const seen = (await list(ana)).filter((n) => n.id === CARLA_NOTE || n.id === BRUNO_NOTE);
    expect(seen).toEqual([
      expect.objectContaining({ id: CARLA_NOTE, author: 'Carla', mine: false }),
      expect.objectContaining({ id: BRUNO_NOTE, author: 'Bruno', mine: false }),
    ]);
    expect(await list(davi)).toEqual([]);
  });

  it('cada sessão lista só as anotações dela', async () => {
    const session1 = `${A}/sessions/${await sessionId(A, ana, 1)}/notes`;
    const { notes } = (await (await call('GET', session1, ana)).json()) as Notes;
    expect(notes.map((n) => n.id)).not.toContain(CARLA_NOTE);
    expect(notes.map((n) => n.id)).not.toContain(BRUNO_NOTE);
  });

  it('a jogadora envia e apaga a própria; a anotação dela some para o outro jogador e aparece para a mestre', async () => {
    const content = `Anotação de teste ${String(Date.now())}`;
    const created = await call('POST', notesA2, carla, { content });
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };

    expect((await list(carla)).find((n) => n.id === id)).toMatchObject({ content, author: 'Carla', mine: true });
    expect((await list(ana)).map((n) => n.id)).toContain(id);
    expect((await list(bruno)).map((n) => n.id)).not.toContain(id);

    expect((await call('DELETE', `${A}/notes/${id}`, bruno)).status).toBe(404);
    expect((await call('DELETE', `${A}/notes/${id}`, carla)).status).toBe(204);
    expect((await list(carla)).map((n) => n.id)).not.toContain(id);
  });

  it('a mestre apaga a anotação de um jogador; o jogador não apaga a de outro', async () => {
    const created = await call('POST', notesA2, bruno, { content: 'Do Bruno, para a mestre apagar' });
    const { id } = (await created.json()) as { id: string };
    expect((await call('DELETE', `${A}/notes/${id}`, carla)).status).toBe(404);
    expect((await call('DELETE', `${A}/notes/${id}`, ana)).status).toBe(204);
    expect((await call('DELETE', `${A}/notes/${BRUNO_NOTE}`, carla)).status).toBe(404);
  });

  it('quem não é membro não envia; a sessão de outra campanha dá 404', async () => {
    expect((await call('POST', notesA2, davi, { content: 'De fora' })).status).toBe(403);
    // A Carla é da Campanha A, mas a sessão é da B.
    expect((await call('POST', `${A}/sessions/${sessionB1}/notes`, carla, { content: 'Sessão errada' })).status).toBe(404);
  });
});
