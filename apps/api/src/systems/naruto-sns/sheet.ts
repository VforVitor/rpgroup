import { z } from 'zod';

/**
 * Ficha de personagem do Naruto Shinobi no Sho e a validação dela por código (Fase 2).
 *
 * A ficha guarda o que o jogador escolhe (nível de campanha, atributos, valores base, pontos gastos
 * nas perícias, aptidões) e, opcionalmente, os totais escritos na ficha de papel. A validação
 * recalcula os totais pelas regras do Livro Básico e aponta onde o escrito diverge do calculado e
 * quais regras de criação foram quebradas. Só o estado atual do personagem (ADR-31).
 *
 * Divisões: o livro arredonda para cima, com uma exceção, o Limite de Poder/Perícia (p. 20).
 */

const ATTRIBUTES = ['strength', 'dexterity', 'agility', 'perception', 'intelligence', 'vigor', 'spirit'] as const;
type Attribute = (typeof ATTRIBUTES)[number];

const ATTRIBUTE_LABELS: Record<Attribute, string> = {
  strength: 'Força',
  dexterity: 'Destreza',
  agility: 'Agilidade',
  perception: 'Percepção',
  intelligence: 'Inteligência',
  vigor: 'Vigor',
  spirit: 'Espírito',
};

const COMBAT = ['cc', 'cd', 'esq', 'lm'] as const;
type Combat = (typeof COMBAT)[number];

/** Habilidades de Combate: o atributo de cada uma (p. 35). */
const COMBAT_RULES: Record<Combat, { label: string; attribute: Attribute }> = {
  cc: { label: 'Combate Corporal', attribute: 'strength' },
  cd: { label: 'Combate à Distância', attribute: 'dexterity' },
  esq: { label: 'Esquiva', attribute: 'agility' },
  lm: { label: 'Ler Movimento', attribute: 'perception' },
};

/** Valor base inicial de cada Habilidade de Combate e quantos pontos podem mudar de lugar (p. 35). */
const COMBAT_BASE = 3;
const COMBAT_BASE_MOVABLE = 2;

/**
 * Perícias da ficha padrão, com o atributo de cada uma. As treinadas não têm total enquanto não
 * recebem pontos (p. 22-24). Voo fica de fora: não está na ficha padrão (p. 53).
 */
const SKILL_RULES = {
  acrobatics: { label: 'Acrobacia', attribute: 'agility', trained: false },
  art: { label: 'Arte', attribute: 'intelligence', trained: false },
  athletics: { label: 'Atletismo', attribute: 'strength', trained: false },
  naturalSciences: { label: 'Ciências Naturais', attribute: 'intelligence', trained: false },
  culture: { label: 'Cultura', attribute: 'intelligence', trained: false },
  occultism: { label: 'Ocultismo', attribute: 'intelligence', trained: true },
  concentration: { label: 'Concentração', attribute: 'intelligence', trained: false },
  disguise: { label: 'Disfarces', attribute: 'perception', trained: false },
  escape: { label: 'Escapar', attribute: 'dexterity', trained: false },
  stealth: { label: 'Furtividade', attribute: 'agility', trained: false },
  animalHandling: { label: 'Lidar com Animais', attribute: 'perception', trained: true },
  mechanisms: { label: 'Mecanismos', attribute: 'intelligence', trained: true },
  medicine: { label: 'Medicina', attribute: 'intelligence', trained: true },
  sleightOfHand: { label: 'Prestidigitação', attribute: 'dexterity', trained: false },
  search: { label: 'Procurar', attribute: 'perception', trained: false },
  alertness: { label: 'Prontidão', attribute: 'perception', trained: false },
  tracking: { label: 'Rastrear', attribute: 'perception', trained: false },
  poisons: { label: 'Venefício', attribute: 'intelligence', trained: true },
} as const satisfies Record<string, { label: string; attribute: Attribute; trained: boolean }>;
type Skill = keyof typeof SKILL_RULES;
const SKILLS = Object.keys(SKILL_RULES) as Skill[];

/**
 * Tabela de Evolução (p. 31): pontos de atributo, de perícia e de poder e o atributo mínimo, por NC.
 * O NC 20 (Kage) tem pontos de poder a mais.
 */
const EVOLUTION: Record<number, { attributes: number; skills: number; powers: number; minAttribute: number }> = {
  4: { attributes: 12, skills: 8, powers: 4, minAttribute: 0 },
  5: { attributes: 18, skills: 12, powers: 6, minAttribute: 1 },
  6: { attributes: 24, skills: 16, powers: 8, minAttribute: 1 },
  7: { attributes: 30, skills: 20, powers: 10, minAttribute: 2 },
  8: { attributes: 36, skills: 24, powers: 12, minAttribute: 2 },
  9: { attributes: 42, skills: 28, powers: 14, minAttribute: 3 },
  10: { attributes: 48, skills: 32, powers: 16, minAttribute: 3 },
  11: { attributes: 54, skills: 36, powers: 18, minAttribute: 4 },
  12: { attributes: 60, skills: 40, powers: 20, minAttribute: 4 },
  13: { attributes: 66, skills: 44, powers: 22, minAttribute: 5 },
  14: { attributes: 72, skills: 48, powers: 24, minAttribute: 5 },
  15: { attributes: 78, skills: 52, powers: 26, minAttribute: 6 },
  16: { attributes: 84, skills: 56, powers: 28, minAttribute: 6 },
  17: { attributes: 90, skills: 60, powers: 30, minAttribute: 7 },
  18: { attributes: 96, skills: 64, powers: 32, minAttribute: 7 },
  19: { attributes: 102, skills: 68, powers: 34, minAttribute: 8 },
  20: { attributes: 108, skills: 72, powers: 40, minAttribute: 8 },
};

const score = z.int().min(0).max(99);

const writtenSchema = z.strictObject({
  vitality: score.optional(),
  chakra: score.optional(),
  cc: score.optional(),
  /** O CC com Acuidade, escrito à parte na ficha (Valor Base + Destreza). */
  ccAcuidade: score.optional(),
  cd: score.optional(),
  esq: score.optional(),
  lm: score.optional(),
  initiative: score.optional(),
  /** null: a perícia treinada sem pontos, que fica sem total na ficha. */
  skills: z.partialRecord(z.enum(SKILLS as [Skill, ...Skill[]]), score.nullable()).optional(),
});

export const sheetSchema = z.strictObject({
  campaignLevel: z.int().min(4).max(20),
  attributes: z.strictObject(Object.fromEntries(ATTRIBUTES.map((a) => [a, score])) as Record<Attribute, typeof score>),
  combatBases: z.strictObject({ cc: score, cd: score, esq: score, lm: score }),
  /** Pontos gastos em cada perícia; as que faltam não receberam pontos. */
  skills: z.partialRecord(z.enum(SKILLS as [Skill, ...Skill[]]), score).default({}),
  /** Nomes das aptidões como no livro. */
  aptitudes: z.array(z.string().trim().min(1).max(120)).max(100).default([]),
  /**
   * Pontos que o mestre concedeu além da Tabela de Evolução, com o motivo. Somam ao disponível,
   * e o relatório mostra de onde veio a diferença.
   */
  grantedPoints: z
    .strictObject({
      attributes: z.int().min(0).max(99).default(0),
      skills: z.int().min(0).max(99).default(0),
      /** Pontos de poder concedidos. O gasto deles ainda não é conferido: o custo de poderes e aptidões varia. */
      powers: z.int().min(0).max(99).default(0),
      reason: z.string().trim().min(1).max(500),
    })
    .optional(),
  /** Totais escritos na ficha de papel, para comparar com o cálculo. */
  written: writtenSchema.optional(),
});

export type Sheet = z.infer<typeof sheetSchema>;
/** A ficha como fica guardada: só o estado (ADR-31), sem os totais escritos no papel, que o app recalcula. */
export type StoredSheet = Omit<Sheet, 'written'>;

export type Computed = {
  vitality: number;
  chakra: number;
  combat: Record<Combat, number> & { ccAcuidade?: number };
  /** null: perícia treinada sem pontos. */
  skills: Record<Skill, number | null>;
  initiative: number;
  points: {
    attributes: { spent: number; available: number; granted: number };
    skills: { spent: number; available: number; granted: number };
    /** Sem "spent": o gasto dos pontos de poder ainda não é calculado. */
    powers: { available: number; granted: number };
  };
};

export type Divergence = { field: string; label: string; written: number | null; expected: number | null; note?: string };
export type Violation = { rule: string; message: string };
export type SheetReport = {
  computed: Computed;
  divergences: Divergence[];
  violations: Violation[];
  /** O motivo dos pontos concedidos pelo mestre, quando houver. */
  grantedReason?: string;
};

export type SheetResult = { ok: true; report: SheetReport; stored: StoredSheet } | { ok: false; problems: string[] };

/** Divisão do livro: arredonda para cima. */
const half = (value: number) => Math.ceil(value / 2);

/** Compara nomes de aptidão sem acentos nem maiúsculas. */
const fold = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();

function hasAptitude(sheet: Sheet, name: string) {
  const wanted = fold(name);
  return sheet.aptitudes.some((a) => fold(a) === wanted);
}

/** Recalcula os valores da ficha pelas regras do livro e pelos modificadores das aptidões. */
export function computeSheet(sheet: Sheet): { computed: Computed; notes: Partial<Record<string, string>> } {
  const { attributes: attr, campaignLevel: nc } = sheet;
  const notes: Partial<Record<string, string>> = {};

  // Energias (p. 21).
  const vitality = 10 + 3 * attr.vigor + 5 * nc;
  let chakra = 10 + 3 * attr.spirit;
  if (hasAptitude(sheet, 'Chakra Expandido')) {
    // +50% do chakra total (Clã Uzumaki, p. 193), arredondado para cima como as divisões do livro.
    chakra = chakra + half(chakra);
    notes.chakra = 'Chakra Expandido: +50%';
  }

  // Habilidades de Combate: Valor Base + Atributo (p. 35), com os bônus das aptidões.
  const combat = Object.fromEntries(
    COMBAT.map((c) => [c, sheet.combatBases[c] + attr[COMBAT_RULES[c].attribute]]),
  ) as Computed['combat'];
  if (hasAptitude(sheet, 'Reflexos')) {
    combat.esq += 1;
    notes.esq = 'Reflexos: +1';
  }
  if (hasAptitude(sheet, 'Intuição')) {
    combat.lm += 1;
    notes.lm = 'Intuição: +1';
  }
  if (hasAptitude(sheet, 'Acuidade')) {
    // Um segundo CC, para os ataques em que a Acuidade vale (p. 61).
    combat.ccAcuidade = sheet.combatBases.cc + attr.dexterity;
    notes.ccAcuidade = 'Acuidade: Valor Base + Destreza';
  }

  // Perícias: metade do atributo, arredondada para cima, mais os pontos gastos (p. 36).
  const skills = Object.fromEntries(
    SKILLS.map((s) => {
      const rule = SKILL_RULES[s];
      const spent = sheet.skills[s] ?? 0;
      return [s, rule.trained && spent === 0 ? null : spent + half(attr[rule.attribute])];
    }),
  ) as Record<Skill, number | null>;

  // Iniciativa: Prontidão + Agilidade (ficha do exemplo, p. 24).
  let initiative = (skills.alertness ?? 0) + attr.agility;
  if (hasAptitude(sheet, 'Diligente')) {
    initiative += 3;
    notes.initiative = 'Diligente: +3';
  }

  const evolution = EVOLUTION[nc];
  if (!evolution) throw new RangeError(`Nível de campanha fora da tabela: ${String(nc)}`);
  // Os pontos concedidos pelo mestre somam ao que a tabela dá.
  const granted = {
    attributes: sheet.grantedPoints?.attributes ?? 0,
    skills: sheet.grantedPoints?.skills ?? 0,
    powers: sheet.grantedPoints?.powers ?? 0,
  };
  const points = {
    attributes: {
      spent: ATTRIBUTES.reduce((sum, a) => sum + attr[a], 0),
      available: evolution.attributes + granted.attributes,
      granted: granted.attributes,
    },
    skills: {
      spent: SKILLS.reduce((sum, s) => sum + (sheet.skills[s] ?? 0), 0),
      available: evolution.skills + granted.skills,
      granted: granted.skills,
    },
    powers: { available: evolution.powers + granted.powers, granted: granted.powers },
  };

  return { computed: { vitality, chakra, combat, skills, initiative, points }, notes };
}

function checkRules(sheet: Sheet, computed: Computed): Violation[] {
  const { attributes: attr, campaignLevel: nc } = sheet;
  const violations: Violation[] = [];
  const evolution = EVOLUTION[nc];
  if (!evolution) return violations;

  // Pontos (p. 31).
  for (const kind of ['attributes', 'skills'] as const) {
    const { spent, available } = computed.points[kind];
    if (spent > available) {
      const label = kind === 'attributes' ? 'atributos' : 'perícias';
      const { granted } = computed.points[kind];
      const source = granted > 0 ? `o NC ${String(nc)} dá ${String(available - granted)}, mais ${String(granted)} do mestre` : `o NC ${String(nc)} dá ${String(available)}`;
      violations.push({ rule: `points.${kind}`, message: `${String(spent)} pontos gastos em ${label}; ${source}.` });
    }
  }

  // Atributos entre o mínimo da tabela e o Nível de Campanha (p. 33).
  for (const a of ATTRIBUTES) {
    if (attr[a] > nc) {
      violations.push({ rule: 'attributes.max', message: `${ATTRIBUTE_LABELS[a]} ${String(attr[a])} passa do NC ${String(nc)}.` });
    }
    if (attr[a] < evolution.minAttribute) {
      violations.push({
        rule: 'attributes.min',
        message: `${ATTRIBUTE_LABELS[a]} ${String(attr[a])} está abaixo do mínimo ${String(evolution.minAttribute)} do NC ${String(nc)}.`,
      });
    }
  }

  // Valores base: somam 12 e no máximo 2 pontos mudam de lugar (p. 35).
  const bases = COMBAT.map((c) => sheet.combatBases[c]);
  const total = bases.reduce((sum, b) => sum + b, 0);
  const moved = bases.reduce((sum, b) => sum + Math.max(0, COMBAT_BASE - b), 0);
  if (total !== COMBAT_BASE * COMBAT.length || moved > COMBAT_BASE_MOVABLE) {
    violations.push({
      rule: 'combatBases',
      message: `Valores base CC ${String(sheet.combatBases.cc)} / CD ${String(sheet.combatBases.cd)} / ESQ ${String(sheet.combatBases.esq)} / LM ${String(sheet.combatBases.lm)}: precisam somar 12, partindo de 3 em cada, com no máximo 2 pontos mudando de lugar.`,
    });
  }

  // Limite de Perícia: metade do NC, arredondada para baixo (p. 36).
  const limit = Math.floor(nc / 2);
  for (const s of SKILLS) {
    const spent = sheet.skills[s] ?? 0;
    if (spent > limit) {
      violations.push({ rule: 'skills.limit', message: `${SKILL_RULES[s].label}: ${String(spent)} pontos gastos; o limite no NC ${String(nc)} é ${String(limit)}.` });
    }
  }

  // Venefício: só com a aptidão Químico, e não no NC 4 (p. 20 e 46).
  const poisons = sheet.skills.poisons ?? 0;
  if (poisons > 0 && nc === 4) {
    violations.push({ rule: 'skills.poisons', message: 'Venefício não pode ser comprada no NC 4.' });
  }
  if (poisons > 0 && !hasAptitude(sheet, 'Químico')) {
    violations.push({ rule: 'skills.poisons', message: 'Venefício só pode ser comprada com a aptidão Químico.' });
  }

  // Pré-requisito das aptidões que mudam valores da ficha.
  if (hasAptitude(sheet, 'Acuidade') && attr.dexterity < 3) {
    violations.push({ rule: 'aptitudes.prerequisite', message: `Acuidade pede Destreza 3; a ficha tem ${String(attr.dexterity)}.` });
  }

  return violations;
}

function compareWritten(sheet: Sheet, computed: Computed, notes: Partial<Record<string, string>>): Divergence[] {
  const written = sheet.written;
  if (!written) return [];
  const divergences: Divergence[] = [];
  const check = (field: string, label: string, value: number | null | undefined, expected: number | null | undefined) => {
    if (value === undefined) return;
    const target = expected ?? null;
    if (value !== target) {
      const note = notes[field.split('.').at(-1) ?? field];
      divergences.push({ field, label, written: value, expected: target, ...(note ? { note } : {}) });
    }
  };

  check('vitality', 'Vitalidade', written.vitality, computed.vitality);
  check('chakra', 'Chakra', written.chakra, computed.chakra);
  for (const c of COMBAT) check(c, COMBAT_RULES[c].label, written[c], computed.combat[c]);
  check('ccAcuidade', 'Combate Corporal com Acuidade', written.ccAcuidade, computed.combat.ccAcuidade);
  check('initiative', 'Iniciativa', written.initiative, computed.initiative);
  for (const s of SKILLS) check(`skills.${s}`, SKILL_RULES[s].label, written.skills?.[s], computed.skills[s]);
  return divergences;
}

/**
 * Valida uma ficha: confere o formato, recalcula os valores e aponta divergências e regras
 * quebradas. Nunca lança por dado inválido; devolve os problemas.
 */
/**
 * Os números de destaque de uma ficha guardada, para o cartão do personagem: o NC e os valores
 * calculados pelas regras do livro (não os escritos na ficha). null se a ficha não passa no schema.
 */
export function summarizeSheet(input: unknown): { label: string; value: number }[] | null {
  const parsed = sheetSchema.safeParse(input);
  if (!parsed.success) return null;
  const { computed } = computeSheet(parsed.data);
  return [
    { label: 'NC', value: parsed.data.campaignLevel },
    { label: 'Vitalidade', value: computed.vitality },
    { label: 'Chakra', value: computed.chakra },
    { label: 'Iniciativa', value: computed.initiative },
  ];
}

export function validateSheet(input: unknown): SheetResult {
  const parsed = sheetSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, problems: parsed.error.issues.map((i) => `${i.path.join('.') || '(ficha)'}: ${i.message}`) };
  }
  const sheet = parsed.data;
  const { computed, notes } = computeSheet(sheet);
  const report: SheetReport = { computed, divergences: compareWritten(sheet, computed, notes), violations: checkRules(sheet, computed) };
  if (sheet.grantedPoints) report.grantedReason = sheet.grantedPoints.reason;
  const stored: StoredSheet = { ...sheet };
  delete (stored as Partial<Sheet>).written;
  return { ok: true, report, stored };
}
