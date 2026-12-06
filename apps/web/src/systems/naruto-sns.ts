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
  return fields;
}

export function kindLabel(kind: string): string {
  return KIND_LABELS[kind] ?? kind;
}
