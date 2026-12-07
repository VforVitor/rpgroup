/**
 * Nomes em português dos tipos e dos campos das entradas do Naruto Shinobi no Sho, na ordem em
 * que o livro mostra os campos. Os campos vêm dos schemas do módulo do sistema na API
 * (apps/api/src/systems/naruto-sns/entries.ts).
 */
export const KIND_LABELS: Record<string, string> = {
  power: 'Poder',
  effect: 'Efeito',
  aptitude: 'Aptidão',
  rule: 'Regra',
};

const FIELD_LABELS: [string, string][] = [
  ['level', 'Nível'],
  ['category', 'Categoria'],
  ['availableFor', 'Disponível para'],
  ['prerequisite', 'Pré-requisito'],
  ['action', 'Ação'],
  ['range', 'Alcance'],
  ['target', 'Alvo'],
  ['area', 'Área de efeito'],
  ['damage', 'Dano'],
  ['duration', 'Duração'],
];

const CATEGORY_LABELS: Record<string, string> = {
  combate: 'Combate',
  manobra: 'Manobra',
  tecnica: 'Técnica',
  geral: 'Geral',
  shinobi: 'Shinobi',
};

/** Os campos da entrada que a tela mostra, já com o nome em português e o valor como texto. */
export function displayFields(data: Record<string, unknown>): { label: string; value: string }[] {
  const fields: { label: string; value: string }[] = [];
  for (const [key, label] of FIELD_LABELS) {
    const value = data[key];
    if (typeof value === 'number') fields.push({ label, value: String(value) });
    else if (typeof value === 'string' && value !== '') {
      fields.push({ label, value: key === 'category' ? (CATEGORY_LABELS[value] ?? value) : value });
    }
  }
  if (data.meta === true) fields.push({ label: 'Meta', value: 'Sim' });
  const cost = chakraCostText(data.chakraCost);
  if (cost !== null) fields.push({ label: 'Custo de Chakra', value: cost });
  return fields;
}

/**
 * O custo de chakra próprio da entrada, como texto. Sem custo próprio vale a regra geral (igual
 * ao nível usado) e a tela não mostra nada. Nas fórmulas, "por nível" é por nível usado (ADR-29).
 */
function chakraCostText(cost: unknown): string | null {
  if (typeof cost !== 'object' || cost === null) return null;
  const { fixed, perLevel, plus, seeText } = cost as Record<string, unknown>;
  if (typeof fixed === 'number') return String(fixed);
  if (typeof perLevel === 'number' && typeof plus === 'number') {
    const formula = `${String(perLevel)} por nível usado`;
    return plus > 0 ? `${String(plus)} + ${formula}` : formula;
  }
  if (seeText === true) return 'ver texto';
  return null;
}

export function kindLabel(kind: string): string {
  return KIND_LABELS[kind] ?? kind;
}

const num = (value: unknown) => (typeof value === 'number' ? String(value) : '?');

/**
 * Os valores calculados da ficha do Shinobi no Sho em linhas curtas, para o relatório da
 * validação. Os nomes dos campos vêm de apps/api/src/systems/naruto-sns/sheet.ts.
 */
export function sheetSummary(computed: Record<string, unknown>): string[] {
  const combat = (computed.combat ?? {}) as Record<string, unknown>;
  const points = (computed.points ?? {}) as Record<string, Record<string, unknown> | undefined>;
  const powers = typeof points.powers?.available === 'number' ? ` · poder ${String(points.powers.available)} disponíveis` : '';
  const acuidade = typeof combat.ccAcuidade === 'number' ? ` (Acuidade ${String(combat.ccAcuidade)})` : '';
  return [
    `Vitalidade ${num(computed.vitality)} · Chakra ${num(computed.chakra)} · Iniciativa ${num(computed.initiative)}`,
    `CC ${num(combat.cc)}${acuidade} · CD ${num(combat.cd)} · ESQ ${num(combat.esq)} · LM ${num(combat.lm)}`,
    `Pontos: atributos ${num(points.attributes?.spent)}/${num(points.attributes?.available)} · perícias ${num(points.skills?.spent)}/${num(points.skills?.available)}${powers}`,
  ];
}
