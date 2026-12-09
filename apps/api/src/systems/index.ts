import { summarizeSheet as summarizeNarutoSheet, validateSheet as validateNarutoSheet } from './naruto-sns/sheet.ts';

/**
 * O que o núcleo precisa de um módulo de sistema de regras. Tudo o que é específico do sistema
 * (o formato da ficha, as regras de criação) fica no módulo; o núcleo só escolhe o módulo pelo
 * sistema de regras da campanha.
 */
export type SheetValidation =
  | {
      ok: true;
      /** A ficha como deve ser guardada. */
      stored: unknown;
      report: { violations: { rule: string; message: string }[] } & Record<string, unknown>;
    }
  | { ok: false; problems: string[] };

/** Um número de destaque da ficha, com o nome que a tela mostra ("Vitalidade", 44). */
export type SheetStat = { label: string; value: number };

export type SystemModule = {
  validateSheet: (input: unknown) => SheetValidation;
  /** Os números de destaque da ficha guardada, para a lista de personagens; null se a ficha não serve. */
  summarize: (sheet: unknown) => SheetStat[] | null;
};

const SYSTEMS: Record<string, SystemModule> = {
  'Naruto Shinobi no Sho': { validateSheet: validateNarutoSheet, summarize: summarizeNarutoSheet },
};

/** O módulo do sistema de regras pelo nome, ou undefined se o sistema ainda não tem módulo. */
export function systemFor(rulesetName: string): SystemModule | undefined {
  return Object.hasOwn(SYSTEMS, rulesetName) ? SYSTEMS[rulesetName] : undefined;
}
