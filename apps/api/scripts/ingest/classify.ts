import type { EntryKind } from '../../src/systems/naruto-sns/entries.ts';

export type Classified = { kind: EntryKind; name: string; data: Record<string, unknown> };

const APTITUDES = ['Aptidões', 'Descrições das Aptidões'];
const POWERS = ['Poderes', 'Descrições dos Poderes Comuns'];

const APTITUDE_CATEGORIES: Record<string, string> = {
  'Aptidões de Combate': 'combate',
  'Aptidões de Manobra': 'manobra',
  'Aptidões de Técnicas': 'tecnica',
  'Aptidões Gerais': 'geral',
  'Aptidões Shinobi': 'shinobi',
};

const LEVEL_GROUP = /^Efeitos? de Nível (\d+)$/i;
const META = /\s*\[Meta\]$/i;

function startsWith(path: string[], prefix: string[]): boolean {
  return prefix.every((title, i) => path[i] === title);
}

/**
 * O tipo da entrada sai do seu lugar no sumário do Livro Básico. O que não é aptidão,
 * poder ou efeito vira regra: o texto continua buscável, só sem campos estruturados.
 */
export function classify(path: string[], hasChildren: boolean): Classified {
  const title = path.at(-1) ?? '';
  const rule: Classified = { kind: 'rule', name: title, data: {} };

  if (startsWith(path, APTITUDES) && path.length === 4) {
    const category = APTITUDE_CATEGORIES[path[2] ?? ''];
    // Títulos como "- Exemplos de Clones -" são seções de texto, não aptidões.
    if (category === undefined || title.startsWith('-')) return rule;
    const meta = META.test(title);
    return { kind: 'aptitude', name: title.replace(META, ''), data: meta ? { category, meta } : { category } };
  }

  if (startsWith(path, POWERS) && path.length >= 3) {
    if (path.length === 3) return { kind: 'power', name: title, data: {} };
    const level = LEVEL_GROUP.exec(path[3] ?? '');
    if (level) {
      // Poder > Efeitos de Nível N > Efeito
      return path.length === 5 ? { kind: 'effect', name: title, data: { level: Number(level[1]) } } : rule;
    }
    // Técnicas de poderes sem níveis de efeito (Iryou Ninjutsu, Rasengan, os selos do Fuuinjutsu).
    // Os nós com filhos são grupos, como "Selos Avançados".
    return hasChildren ? rule : { kind: 'effect', name: title, data: {} };
  }

  return rule;
}
