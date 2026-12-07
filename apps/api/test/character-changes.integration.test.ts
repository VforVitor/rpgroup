/**
 * Mudanças de personagem contra o Supabase local (npx supabase start + db reset), com o seed:
 * login real, a função apply_character_change real e o RLS real (ADR-54).
 *
 * A técnica que este teste acrescenta ao Kenji tem um nome que nenhum outro teste busca, e sai de
 * novo no fim.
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

// Do seed: Campanha A (Ana mestre; Bruno e Carla jogadores), Kenji (PC da Carla), Ryuu Sombrio
// (NPC oculto), Hana (PC da Ana na Campanha B) e o efeito Canhão.
const A = '/campaigns/c0000000-0000-4000-8000-00000000000a';
const KENJI = `${A}/characters/d0000000-0000-4000-8000-000000000001`;
const RYUU = `${A}/characters/d0000000-0000-4000-8000-000000000002`;
const HANA = '/campaigns/c0000000-0000-4000-8000-00000000000b/characters/d0000000-0000-4000-8000-000000000003';
const CANHAO = 'e0000000-0000-4000-8000-000000000002';

const SHEET = {
  campaignLevel: 4,
  attributes: { strength: 0, dexterity: 4, agility: 3, perception: 0, intelligence: 2, vigor: 1, spirit: 2 },
  combatBases: { cc: 3, cd: 4, esq: 4, lm: 1 },
  skills: { acrobatics: 1, alertness: 2 },
  aptitudes: ['Reflexos'],
};

type Details = { character: { techniques: { id: string; customName: string | null }[]; sheet: unknown } };
type Changes = { changes: { reason: string; changedBy: string | null; sessionNumber: number | null; sheetBefore: unknown; sheetAfter: unknown; techniquesAdded: unknown[]; techniquesRemoved: unknown[] }[] };

let ana: string;
let bruno: string;
let carla: string;
let session2: string;

beforeAll(async () => {
  [ana, bruno, carla] = await Promise.all([login('ana@rpgroup.test'), login('bruno@rpgroup.test'), login('carla@rpgroup.test')]);
  const { sessions } = (await (await call('GET', `${A}/sessions`, carla)).json()) as { sessions: { id: string; number: number }[] };
  const found = sessions.find((s) => s.number === 2);
  if (!found) throw new Error('Sessão 2 do seed não encontrada');
  session2 = found.id;
});

describe('mudanças de personagem com o Supabase local', () => {
  it('a jogadora acrescenta e tira uma técnica do próprio PC, e o histórico guarda quem, a sessão e o motivo', async () => {
    const name = `Técnica de Teste ${String(Date.now())}`;
    const added = await call('POST', `${KENJI}/changes`, carla, {
      sessionId: session2,
      reason: 'Aprendeu na sessão 2',
      addTechniques: [{ entryId: CANHAO, customName: name, powerLevel: 1 }],
    });
    expect(added.status).toBe(201);

    const { character } = (await (await call('GET', KENJI, carla)).json()) as Details;
    const technique = character.techniques.find((t) => t.customName === name);
    expect(technique).toBeDefined();

    const [latest] = ((await (await call('GET', `${KENJI}/changes`, carla)).json()) as Changes).changes;
    expect(latest).toMatchObject({
      reason: 'Aprendeu na sessão 2',
      changedBy: 'Carla',
      sessionNumber: 2,
      sheetBefore: null,
      sheetAfter: null,
      techniquesAdded: [{ name: 'Canhão', customName: name, powerLevel: 1 }],
      techniquesRemoved: [],
    });

    const removed = await call('POST', `${KENJI}/changes`, carla, { reason: 'Desfaz o teste', removeTechniqueIds: [technique?.id] });
    expect(removed.status).toBe(201);
    const after = (await (await call('GET', KENJI, carla)).json()) as Details;
    expect(after.character.techniques.map((t) => t.customName)).not.toContain(name);
    const [undone] = ((await (await call('GET', `${KENJI}/changes`, carla)).json()) as Changes).changes;
    expect(undone?.techniquesRemoved).toEqual([{ name: 'Canhão', customName: name, powerLevel: 1 }]);
  });

  it('o mestre muda a ficha do PC de um jogador; a ficha guardada não tem os totais escritos', async () => {
    const { character: before } = (await (await call('GET', KENJI, ana)).json()) as Details;
    const res = await call('POST', `${KENJI}/changes`, ana, { reason: 'Correção do mestre', sheet: { ...SHEET, written: { esq: 8 } } });
    expect(res.status).toBe(201);
    const { character } = (await (await call('GET', KENJI, ana)).json()) as Details;
    expect(character.sheet).toEqual(SHEET);
    const [latest] = ((await (await call('GET', `${KENJI}/changes`, bruno)).json()) as Changes).changes;
    expect(latest).toMatchObject({ reason: 'Correção do mestre', changedBy: 'Ana', sheetBefore: before.sheet, sheetAfter: SHEET, techniquesAdded: [] });
  });

  it('regra quebrada não muda nada', async () => {
    const res = await call('POST', `${KENJI}/changes`, carla, { reason: 'Quebrada', sheet: { ...SHEET, skills: { acrobatics: 3 } } });
    expect(res.status).toBe(422);
    const { changes } = (await (await call('GET', `${KENJI}/changes`, carla)).json()) as Changes;
    expect(changes.map((c) => c.reason)).not.toContain('Quebrada');
  });

  it('o jogador não muda o PC de outro jogador, nem o NPC oculto, nem um personagem de outra campanha', async () => {
    expect((await call('POST', `${KENJI}/changes`, bruno, { reason: 'Mexe no Kenji', sheet: SHEET })).status).toBe(404);
    expect((await call('POST', `${RYUU}/changes`, carla, { reason: 'Mexe no Ryuu', sheet: SHEET })).status).toBe(404);
    expect((await call('GET', RYUU, carla)).status).toBe(404);
    expect((await call('POST', `${HANA}/changes`, carla, { reason: 'Mexe na Hana', sheet: SHEET })).status).toBe(404);
  });
});
