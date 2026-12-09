/**
 * As contagens da lista de sessões contra o Supabase local (npx supabase start + db reset), com o
 * seed: login real e RLS real. Só o provedor de LLM é falso. O teste cria uma sessão só dele (número
 * alto), porque os arquivos de integração rodam em paralelo, e a apaga no fim.
 */
import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { parseEnv } from '../src/env.ts';
import { depsFromEnv } from '../src/from-env.ts';
import type { Session } from '../src/sessions.ts';

const env = parseEnv({ WEB_ORIGIN: 'http://localhost:5173', ...process.env });
const OUTPUT = {
  summary: 'O grupo chegou à vila.',
  events: [
    { description: 'Luta na ponte', participants: ['Kenji'] },
    { description: 'Segredo do Ryuu', participants: ['Ryuu Sombrio'] },
    { description: 'Chegada à vila', participants: [] },
  ],
};
const app = createApp({
  ...depsFromEnv(env),
  llm: { model: 'modelo-falso', complete: () => Promise.resolve({ ok: true, content: JSON.stringify(OUTPUT), usage: { promptTokens: 1, completionTokens: 1 } }) },
});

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

// Do seed: Campanha A (Ana mestre; Bruno e Carla jogadores).
const A = '/campaigns/c0000000-0000-4000-8000-00000000000a';

let ana: string;
let bruno: string;
let carla: string;
let sessionId: string;

const counts = async (token: string) => {
  const { sessions } = (await (await call('GET', `${A}/sessions`, token)).json()) as { sessions: Session[] };
  const session = sessions.find((s) => s.id === sessionId);
  return session && { notes: session.notes, pending: session.pending, approved: session.approved };
};

beforeAll(async () => {
  [ana, bruno, carla] = await Promise.all([login('ana@rpgroup.test'), login('bruno@rpgroup.test'), login('carla@rpgroup.test')]);
  const session = await call('POST', `${A}/sessions`, ana, { number: 3000 + (Date.now() % 1000) });
  sessionId = ((await session.json()) as { id: string }).id;
});

afterAll(async () => {
  await call('DELETE', `${A}/sessions/${sessionId}`, ana);
});

describe('contagens da lista de sessões com o Supabase local', () => {
  it('uma sessão nova vem zerada para todos', async () => {
    const zero = { notes: 0, pending: 0, approved: 0 };
    expect(await counts(ana)).toEqual(zero);
    expect(await counts(carla)).toEqual(zero);
  });

  it('cada um conta o que o RLS deixa ver: o jogador, só as próprias anotações e só o aprovado e visível', async () => {
    await call('POST', `${A}/sessions/${sessionId}/notes`, carla, { content: 'Anotação da Carla.' });
    const note = await call('POST', `${A}/sessions/${sessionId}/notes`, bruno, { content: 'Anotação do Bruno.' });
    const noteId = ((await note.json()) as { id: string }).id;
    expect((await call('POST', `${A}/notes/${noteId}/extract`, ana)).status).toBe(201);

    // Três eventos propostos e o resumo proposto esperam a mestre; os jogadores não veem propostas.
    expect(await counts(ana)).toEqual({ notes: 2, pending: 4, approved: 0 });
    expect(await counts(carla)).toEqual({ notes: 1, pending: 0, approved: 0 });

    const record = (await (await call('GET', `${A}/sessions/${sessionId}/record`, ana)).json()) as {
      events: { id: string; description: string }[];
    };
    const byName = (description: string) => record.events.find((e) => e.description === description)?.id ?? '';
    // Um evento aprovado e visível, um aprovado e oculto (segredo), e o resumo aprovado.
    expect((await call('PATCH', `${A}/events/${byName('Luta na ponte')}`, ana, { status: 'approved', visibility: 'public' })).status).toBe(204);
    expect((await call('PATCH', `${A}/events/${byName('Segredo do Ryuu')}`, ana, { status: 'approved' })).status).toBe(204);
    expect((await call('PATCH', `${A}/sessions/${sessionId}/summary`, ana, { status: 'approved' })).status).toBe(204);

    expect(await counts(ana)).toEqual({ notes: 2, pending: 1, approved: 2 });
    expect(await counts(carla)).toEqual({ notes: 1, pending: 0, approved: 1 });
    expect(await counts(bruno)).toEqual({ notes: 1, pending: 0, approved: 1 });
  });
});
