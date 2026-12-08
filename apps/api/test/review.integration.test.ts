/**
 * Registro da sessão e fila de aprovação contra o Supabase local (npx supabase start + db reset),
 * com o seed: login real, RLS real e as funções reais. Só o provedor de LLM é falso.
 *
 * O teste cria uma sessão só dele (número alto) e um nome sugerido único: os arquivos de
 * integração rodam em paralelo, e a extração também usa a sessão 2 e o nome "Itachi". No fim, apaga
 * a sessão (o que leva junto anotação, eventos e resumo) e o NPC criado.
 */
import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { parseEnv } from '../src/env.ts';
import { depsFromEnv } from '../src/from-env.ts';
import type { SessionRecord } from '../src/review.ts';

const env = parseEnv({ WEB_ORIGIN: 'http://localhost:5173', ...process.env });
const SUGGESTED = `Itachi ${String(Date.now())}`;
const DISCARDED = `Gato ${String(Date.now())}`;
const OUTPUT = {
  summary: 'O grupo chegou à vila.',
  events: [
    { description: 'Luta na ponte', participants: ['Kenji', 'Ryuu Sombrio', SUGGESTED, DISCARDED] },
    { description: 'Segredo do Ryuu', participants: ['Ryuu Sombrio'] },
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

// Do seed: Campanha A (Ana mestre; Carla jogadora, dona do Kenji; Ryuu Sombrio é NPC oculto).
const A = '/campaigns/c0000000-0000-4000-8000-00000000000a';

let ana: string;
let carla: string;
let sessionId: string;
let createdNpc: string | null = null;

const record = async (token: string) => (await (await call('GET', `${A}/sessions/${sessionId}/record`, token)).json()) as SessionRecord;

beforeAll(async () => {
  [ana, carla] = await Promise.all([login('ana@rpgroup.test'), login('carla@rpgroup.test')]);
  const session = await call('POST', `${A}/sessions`, ana, { number: 5000 + (Date.now() % 4000) });
  sessionId = ((await session.json()) as { id: string }).id;
  const note = await call('POST', `${A}/sessions/${sessionId}/notes`, carla, { content: 'Anotação da Carla para a fila.' });
  const noteId = ((await note.json()) as { id: string }).id;
  const extracted = await call('POST', `${A}/notes/${noteId}/extract`, ana);
  if (extracted.status !== 201) throw new Error(`A extração falhou: ${String(extracted.status)}`);
});

afterAll(async () => {
  await call('DELETE', `${A}/sessions/${sessionId}`, ana);
  if (createdNpc) await call('DELETE', `${A}/characters/${createdNpc}`, ana);
});

describe('registro da sessão e fila de aprovação com o Supabase local', () => {
  it('antes da aprovação, a jogadora não vê nada; a mestre vê as propostas, os participantes, a sugestão e a autora', async () => {
    expect(await record(carla)).toEqual({ summary: null, events: [] });
    const { summary, events } = await record(ana);
    expect(summary).toEqual({ content: 'O grupo chegou à vila.', status: 'proposed' });
    expect(events.map((e) => [e.description, e.status, e.visibility, e.participants.map((p) => p.name), e.suggestedNames, e.sourceAuthor])).toEqual([
      ['Luta na ponte', 'proposed', 'gm_only', ['Kenji', 'Ryuu Sombrio'], [DISCARDED, SUGGESTED], 'Carla'],
      ['Segredo do Ryuu', 'proposed', 'gm_only', ['Ryuu Sombrio'], [], 'Carla'],
    ]);
  });

  it('a jogadora não aprova, não publica e não descarta', async () => {
    const [first] = (await record(ana)).events;
    if (!first) throw new Error('sem eventos');
    expect((await call('PATCH', `${A}/events/${first.id}`, carla, { status: 'approved', visibility: 'public' })).status).toBe(404);
    expect((await call('DELETE', `${A}/events/${first.id}`, carla)).status).toBe(404);
    expect((await call('PATCH', `${A}/sessions/${sessionId}/summary`, carla, { status: 'approved' })).status).toBe(404);
    expect((await record(ana)).events.map((e) => e.status)).toEqual(['proposed', 'proposed']);
  });

  it('o registro de outra sessão não traz estes eventos', async () => {
    const ids = (await record(ana)).events.map((e) => e.id);
    const { sessions } = (await (await call('GET', `${A}/sessions`, ana)).json()) as { sessions: { id: string; number: number }[] };
    const other = sessions.find((s) => s.number === 1);
    if (!other) throw new Error('Sessão 1 do seed não encontrada');
    const res = await call('GET', `${A}/sessions/${other.id}/record`, ana);
    expect(((await res.json()) as SessionRecord).events.map((e) => e.id).filter((id) => ids.includes(id))).toEqual([]);
  });

  it('a jogadora não resolve nem descarta sugestão; a mestre descarta uma, e a outra fica', async () => {
    const [first] = (await record(ana)).events;
    if (!first) throw new Error('sem eventos');
    expect((await call('POST', `${A}/events/${first.id}/suggestions/resolve`, carla, { name: SUGGESTED })).status).toBe(404);
    expect((await call('POST', `${A}/events/${first.id}/suggestions/discard`, carla, { name: DISCARDED })).status).toBe(404);
    expect((await call('POST', `${A}/events/${first.id}/suggestions/discard`, ana, { name: DISCARDED })).status).toBe(204);
    expect((await record(ana)).events[0]?.suggestedNames).toEqual([SUGGESTED]);
  });

  it('a mestre aprova; a jogadora passa a ver o resumo e só o evento público, sem o NPC oculto', async () => {
    const [first, second] = (await record(ana)).events;
    if (!first || !second) throw new Error('sem eventos');
    expect((await call('PATCH', `${A}/events/${first.id}`, ana, { description: 'Luta na ponte, revisada', status: 'approved', visibility: 'public' })).status).toBe(204);
    expect((await call('PATCH', `${A}/events/${second.id}`, ana, { status: 'approved' })).status).toBe(204);
    expect((await call('PATCH', `${A}/sessions/${sessionId}/summary`, ana, { status: 'approved' })).status).toBe(204);

    const seen = await record(carla);
    expect(seen.summary).toEqual({ content: 'O grupo chegou à vila.', status: 'approved' });
    expect(seen.events).toEqual([
      { id: first.id, description: 'Luta na ponte, revisada', status: 'approved', visibility: 'public',
        participants: [{ id: expect.any(String) as string, name: 'Kenji' }], suggestedNames: [], sourceAuthor: 'Carla' },
    ]);
  });

  it('a mestre resolve a sugestão criando um NPC público, que a jogadora passa a ver no evento', async () => {
    const [first] = (await record(ana)).events;
    if (!first) throw new Error('sem eventos');
    const res = await call('POST', `${A}/events/${first.id}/suggestions/resolve`, ana, { name: SUGGESTED });
    expect(res.status).toBe(201);
    createdNpc = ((await res.json()) as { characterId: string }).characterId;
    expect((await record(ana)).events[0]?.suggestedNames).toEqual([]);
    expect((await record(carla)).events[0]?.participants.map((p) => p.name)).toEqual([SUGGESTED, 'Kenji'].sort((a, b) => a.localeCompare(b)));
  });

  it('a mestre desliga e liga um participante, e descarta (apaga) um evento', async () => {
    const [first, second] = (await record(ana)).events;
    if (!first || !second || !createdNpc) throw new Error('sem eventos');
    expect((await call('DELETE', `${A}/events/${first.id}/participants/${createdNpc}`, ana)).status).toBe(204);
    expect((await record(ana)).events[0]?.participants.map((p) => p.name)).toEqual(['Kenji', 'Ryuu Sombrio']);
    expect((await call('POST', `${A}/events/${first.id}/participants`, ana, { characterId: createdNpc })).status).toBe(204);
    expect((await call('POST', `${A}/events/${first.id}/participants`, ana, { characterId: createdNpc })).status).toBe(204);
    expect((await call('POST', `${A}/events/${first.id}/participants`, carla, { characterId: createdNpc })).status).toBe(404);

    expect((await call('DELETE', `${A}/events/${second.id}`, ana)).status).toBe(204);
    expect((await record(ana)).events.map((e) => e.description)).toEqual(['Luta na ponte, revisada']);
  });
});
