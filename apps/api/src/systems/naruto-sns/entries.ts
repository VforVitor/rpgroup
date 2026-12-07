import { z } from 'zod';

/**
 * Schemas do campo `data` das entradas do livro (rule_entries), por tipo.
 * Tudo é opcional, porque o livro nem sempre traz todos os campos (docs/arquitetura.md, 3.2).
 * Os objetos são estritos: um campo desconhecido indica erro na extração e manda a entrada
 * para o relatório de inválidas, em vez de gravar lixo no banco (ADR-28).
 */

const text = z.string().trim().min(1);
const level = z.int().min(1);

/**
 * Custo de chakra próprio, só para entradas que fogem da regra geral (ADR-29). Três formas:
 * - `fixed`: um valor fixo. `fixed: 0` cobre técnicas sem custo, como o Hachimon Tonkou
 *   (Livro Básico, p. 86).
 * - `perLevel` e `plus`: uma fórmula pelo nível usado, como o Rasengan Elemental,
 *   "2 +1 por nível do poder" (p. 123). O "nível do poder" das fórmulas é o nível usado na ação.
 * - `seeText`: o custo depende do texto do livro e não é calculado; quem usa lê a entrada.
 */
export const chakraOverrideSchema = z.union([
  z.strictObject({ fixed: z.int().min(0) }),
  z.strictObject({ perLevel: z.int().min(1), plus: z.int().min(0) }),
  z.strictObject({ seeText: z.literal(true) }),
]);
export type ChakraOverride = z.infer<typeof chakraOverrideSchema>;

const powerData = z.strictObject({
  chakraCost: chakraOverrideSchema.optional(),
});

const effectData = z.strictObject({
  level: level.optional(),
  availableFor: text.optional(),
  prerequisite: text.optional(),
  action: text.optional(),
  range: text.optional(),
  target: text.optional(),
  area: text.optional(),
  damage: text.optional(),
  duration: text.optional(),
  chakraCost: chakraOverrideSchema.optional(),
});

const aptitudeData = z.strictObject({
  category: z.enum(['combate', 'manobra', 'tecnica', 'geral', 'shinobi']).optional(),
  prerequisite: text.optional(),
  meta: z.boolean().optional(),
});

const ruleData = z.strictObject({});

export const entryDataSchemas = {
  power: powerData,
  effect: effectData,
  aptitude: aptitudeData,
  rule: ruleData,
} as const;

export type EntryKind = keyof typeof entryDataSchemas;
export type EntryData<K extends EntryKind> = z.infer<(typeof entryDataSchemas)[K]>;

export type ParseResult =
  | { ok: true; kind: EntryKind; data: Record<string, unknown> }
  | { ok: false; problems: string[] };

export function isEntryKind(kind: string): kind is EntryKind {
  return Object.hasOwn(entryDataSchemas, kind);
}

/** Valida o `data` de uma entrada pelo schema do seu tipo. Nunca lança; devolve os problemas. */
export function parseEntryData(kind: string, data: unknown): ParseResult {
  if (!isEntryKind(kind)) return { ok: false, problems: [`tipo de entrada desconhecido: ${kind}`] };
  const result = entryDataSchemas[kind].safeParse(data);
  if (!result.success) {
    return {
      ok: false,
      problems: result.error.issues.map((issue) => `${issue.path.join('.') || '(data)'}: ${issue.message}`),
    };
  }
  return { ok: true, kind, data: result.data };
}
