/**
 * Personagens contra o Supabase local (npx supabase start + db reset), com o seed: login real, a
 * função create_character real e o RLS real (ADR-49, ADR-51).
 *
 * Os outros testes de integração buscam pelas técnicas do seed; o personagem salvo aqui tem nomes
 * que não batem com elas e é apagado no fim.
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

// Do seed: Campanha A (Ana mestre, Carla jogadora) e o efeito Canhão.
const CAMPAIGN_A = 'c0000000-0000-4000-8000-00000000000a';
const CANHAO = 'e0000000-0000-4000-8000-000000000002';
const base = `/campaigns/${CAMPAIGN_A}/characters`;

const SHEET = {
  campaignLevel: 4,
  attributes: { strength: 0, dexterity: 4, agility: 3, perception: 0, intelligence: 2, vigor: 1, spirit: 2 },
  combatBases: { cc: 3, cd: 4, esq: 4, lm: 1 },
  skills: { acrobatics: 1, alertness: 2 },
  aptitudes: ['Acuidade', 'Reflexos'],
  written: { vitality: 33, esq: 8 },
};

type Listed = { characters: { id: string; name: string; ownedByMe: boolean; techniques: { name: string; customName: string | null }[]; stats: { label: string; value: number }[] | null }[] };

let ana: string;
let carla: string;
let davi: string;

beforeAll(async () => {
  [ana, carla, davi] = await Promise.all([login('ana@rpgroup.test'), login('carla@rpgroup.test'), login('davi@rpgroup.test')]);
});

describe('personagens com o Supabase local', () => {
  it('a jogadora valida, salva o próprio PC com técnica, vê na lista e apaga', async () => {
    const validated = (await (await call('POST', `${base}/validate`, carla, SHEET)).json()) as { ok: boolean; report: { violations: unknown[] } };
    expect(validated).toMatchObject({ ok: true, report: { violations: [] } });

    const name = `Integração ${String(Date.now())}`;
    const saved = await call('POST', base, carla, {
      name,
      kind: 'pc',
      sheet: SHEET,
      techniques: [{ entryId: CANHAO, customName: 'Disparo de Teste', powerLevel: 1 }],
    });
    expect(saved.status).toBe(201);
    const { id } = (await saved.json()) as { id: string };

    const mine = ((await (await call('GET', base, carla)).json()) as Listed).characters.find((c) => c.id === id);
    expect(mine).toMatchObject({ name, ownedByMe: true, techniques: [{ name: 'Canhão', customName: 'Disparo de Teste' }] });
    // A lista traz os números de destaque calculados da ficha guardada, e não a ficha.
    expect(mine?.stats?.map((stat) => stat.label)).toEqual(['NC', 'Vitalidade', 'Chakra', 'Iniciativa']);
    expect(mine?.stats?.[0]).toEqual({ label: 'NC', value: SHEET.campaignLevel });
    expect(mine && 'sheet' in mine).toBe(false);
    const forGm = ((await (await call('GET', base, ana)).json()) as Listed).characters.find((c) => c.id === id);
    expect(forGm?.ownedByMe).toBe(false);

    expect((await call('DELETE', `${base}/${id}`, carla)).status).toBe(204);
  });

  it('não salva com regra quebrada nem com técnica que não é do sistema da campanha', async () => {
    const broken = await call('POST', base, carla, { name: 'Quebrado', kind: 'pc', sheet: { ...SHEET, skills: { acrobatics: 3 } } });
    expect(broken.status).toBe(422);
    const wrongEntry = await call('POST', base, carla, {
      name: 'Técnica Errada',
      kind: 'pc',
      sheet: SHEET,
      techniques: [{ entryId: '00000000-0000-4000-8000-000000000000' }],
    });
    expect(wrongEntry.status).toBe(400);
    expect(await wrongEntry.json()).toEqual({ error: 'invalid_technique' });
    const names = ((await (await call('GET', base, ana)).json()) as Listed).characters.map((c) => c.name);
    expect(names).not.toContain('Técnica Errada');
  });

  it('a jogadora não vê o NPC oculto, não salva NPC e não apaga o PC de outra pessoa', async () => {
    const names = ((await (await call('GET', base, carla)).json()) as Listed).characters.map((c) => c.name);
    expect(names).toContain('Kenji');
    expect(names).not.toContain('Ryuu Sombrio');
    expect((await call('POST', base, carla, { name: 'NPC', kind: 'npc' })).status).toBe(403);
    // Hana é o PC da Ana na Campanha B, que a Carla nem vê.
    expect((await call('DELETE', `/campaigns/c0000000-0000-4000-8000-00000000000b/characters/d0000000-0000-4000-8000-000000000003`, carla)).status).toBe(404);
  });

  it('quem não é da campanha recebe 404', async () => {
    expect((await call('POST', base, davi, { name: 'Intruso', kind: 'pc', sheet: SHEET })).status).toBe(404);
    expect(await (await call('GET', base, davi)).json()).toEqual({ characters: [] });
  });
});
