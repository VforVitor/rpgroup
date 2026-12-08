/**
 * Extração contra o Supabase local (npx supabase start + db reset), com o seed: login real, RLS
 * real e a função save_extraction real. Só o provedor de LLM é falso: ele devolve uma resposta
 * fixa e guarda as mensagens que recebeu. O que este teste grava é apagado no fim.
 */
import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.ts';
import { parseEnv } from '../src/env.ts';
import { depsFromEnv } from '../src/from-env.ts';
import type { ChatClient, ChatMessage } from '../src/llm.ts';

const env = parseEnv({ WEB_ORIGIN: 'http://localhost:5173', ...process.env });

const OUTPUT = {
  summary: 'Kenji enfrentou o Ryuu Sombrio na ponte.',
  events: [
    { description: 'Luta na ponte', participants: ['Kenji', 'ryuu sombrio', 'Itachi'] },
    { description: 'Kaminari Dama aprendida', participants: ['Kenji'] },
  ],
};
const complete = vi.fn<ChatClient['complete']>(() =>
  Promise.resolve({ ok: true, content: JSON.stringify(OUTPUT), usage: { promptTokens: 500, completionTokens: 120 } }),
);
const app = createApp({ ...depsFromEnv(env), llm: { model: 'modelo-falso', complete } });

async function login(email: string) {
  const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
  const { data, error } = await supabase.auth.signInWithPassword({ email, password: 'senha-de-teste' });
  if (error) throw new Error(`Login do usuário de teste falhou: ${error.message}`);
  return data.session.access_token;
}

const as = (token: string) => createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, { accessToken: () => Promise.resolve(token) });
const extract = (token: string) =>
  app.request(`${A}/notes/${CARLA_NOTE}/extract`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });

// Do seed: Campanha A (Ana mestre; Carla jogadora, dona do Kenji; Ryuu Sombrio é NPC oculto). A
// anotação da Carla é da sessão 2. Davi não participa de nada.
const A = '/campaigns/c0000000-0000-4000-8000-00000000000a';
const CARLA_NOTE = 'd4000000-0000-4000-8000-000000000001';

let ana: string;
let carla: string;
let davi: string;
const created: string[] = [];
// A sessão da anotação (a 2 do seed). Os arquivos de integração rodam em paralelo, e outros
// também gravam resumos na Campanha A: este teste lê e apaga só o resumo desta sessão.
let session2: string;

beforeAll(async () => {
  [ana, carla, davi] = await Promise.all([login('ana@rpgroup.test'), login('carla@rpgroup.test'), login('davi@rpgroup.test')]);
  const { data } = await as(ana).from('campaign_documents').select('session_id').eq('id', CARLA_NOTE).single();
  session2 = (data as { session_id: string }).session_id;
});

afterAll(async () => {
  if (created.length > 0) await as(ana).from('session_events').delete().in('id', created);
  await as(ana).from('session_summaries').delete().eq('session_id', session2);
});

describe('extração com o Supabase local e um provedor falso', () => {
  it('a mestre extrai a anotação de uma jogadora: tudo nasce proposto e oculto, ligado aos personagens', async () => {
    complete.mockClear();
    const res = await extract(ana);
    expect(res.status).toBe(201);
    const body = (await res.json()) as { summary: string; events: { id: string; participants: string[]; suggestedNames: string[] }[] };
    created.push(...body.events.map((e) => e.id));
    expect(['created', 'replaced']).toContain(body.summary);
    expect(body.events.map((e) => [e.participants, e.suggestedNames])).toEqual([
      [['Kenji', 'Ryuu Sombrio'], ['Itachi']],
      [['Kenji'], []],
    ]);

    // A mestre vê o NPC oculto, então ele vai na lista de personagens do prompt.
    const prompt = (complete.mock.calls[0]?.[0] ?? []).map((m: ChatMessage) => m.content).join('\n');
    expect(prompt).toContain('Ryuu Sombrio');
    expect(prompt).toContain('Kenji enfrentou o Ryuu Sombrio na ponte e aprendeu a Kaminari Dama.');

    const { data: events } = await as(ana).from('session_events').select('description, status, visibility, source_document_id').in('id', created).order('created_at');
    expect(events).toEqual([
      { description: 'Luta na ponte', status: 'proposed', visibility: 'gm_only', source_document_id: CARLA_NOTE },
      { description: 'Kaminari Dama aprendida', status: 'proposed', visibility: 'gm_only', source_document_id: CARLA_NOTE },
    ]);
    const { data: suggestions } = await as(ana).from('event_suggested_participants').select('name').in('event_id', created);
    expect(suggestions).toEqual([{ name: 'Itachi' }]);
    const { data: summary } = await as(ana).from('session_summaries').select('content, status').eq('session_id', session2);
    expect(summary).toEqual([{ content: OUTPUT.summary, status: 'proposed' }]);
  });

  it('a jogadora não vê nada do que foi proposto, nem as sugestões', async () => {
    const { data: events } = await as(carla).from('session_events').select('id').in('id', created);
    const { data: suggestions } = await as(carla).from('event_suggested_participants').select('name');
    const { data: summary } = await as(carla).from('session_summaries').select('content');
    expect([events, suggestions, summary]).toEqual([[], [], []]);
  });

  it('o banco recusa a gravação de quem não é mestre, mesmo chamando direto, e o store devolve not_found', async () => {
    const store = depsFromEnv(env).extraction;
    const user = { id: 'a0000000-0000-4000-8000-000000000003', accessToken: carla };
    expect(await store.save(user, CARLA_NOTE, 'Resumo da jogadora', [{ description: 'Da jogadora', characterIds: [], suggestedNames: [] }]))
      .toEqual({ error: 'not_found' });
  });

  it('a autora da anotação não extrai, e quem não participa recebe 404, sem chamar o provedor', async () => {
    complete.mockClear();
    expect((await extract(carla)).status).toBe(403);
    expect((await extract(davi)).status).toBe(404);
    expect(complete).not.toHaveBeenCalled();
  });
});
