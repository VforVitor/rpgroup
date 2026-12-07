import type { SheetResult } from '../src/systems/naruto-sns/sheet.ts';

const show = (value: number | null) => (value === null ? 'sem total' : String(value));

/** O resultado da validação de uma ficha em linhas de texto, para o terminal. */
export function formatSheetResult(result: SheetResult): string[] {
  if (!result.ok) return ['Ficha fora do formato:', ...result.problems.map((p) => `  - ${p}`)];
  const { computed, divergences, violations } = result.report;
  const { combat, points } = computed;
  const lines = [
    `Vitalidade ${String(computed.vitality)}, Chakra ${String(computed.chakra)}, Iniciativa ${String(computed.initiative)}`,
    `CC ${String(combat.cc)}${combat.ccAcuidade === undefined ? '' : ` (Acuidade ${String(combat.ccAcuidade)})`}, CD ${String(combat.cd)}, ESQ ${String(combat.esq)}, LM ${String(combat.lm)}`,
    `Pontos: atributos ${String(points.attributes.spent)}/${String(points.attributes.available)}, perícias ${String(points.skills.spent)}/${String(points.skills.available)}, poder ${String(points.powers.available)} disponíveis`,
  ];
  if (result.report.grantedReason !== undefined) {
    lines.push(`Concedidos pelo mestre: ${String(points.attributes.granted)} de atributo, ${String(points.skills.granted)} de perícia e ${String(points.powers.granted)} de poder (${result.report.grantedReason})`);
  }
  if (divergences.length === 0 && violations.length === 0) return [...lines, 'Nenhuma divergência nem regra quebrada.'];
  if (divergences.length > 0) {
    lines.push(`Divergências (${String(divergences.length)}):`);
    for (const d of divergences) {
      lines.push(`  - ${d.label}: ${show(d.written)} na ficha, deveria ser ${show(d.expected)}${d.note ? ` (${d.note})` : ''}`);
    }
  }
  if (violations.length > 0) {
    lines.push(`Regras quebradas (${String(violations.length)}):`);
    for (const v of violations) lines.push(`  - ${v.message}`);
  }
  return lines;
}
