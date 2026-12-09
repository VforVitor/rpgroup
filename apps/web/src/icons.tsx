/**
 * Ícones do app, desenhados aqui mesmo em SVG: nenhum arquivo nem fonte de fora (a CSP só libera a
 * própria origem). Traço de 1,75, na cor do texto em volta. São decorativos: quem dá o sentido é o
 * texto ao lado, então ficam escondidos do leitor de tela.
 */

const PATHS = {
  campaigns: 'M4 5h11l5 5v9H4zM15 5v5h5M8 13h8M8 16h5',
  book: 'M5 4h10a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h10',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5v.01',
  sessions: 'M4 7h16v13H4zM4 11h16M8 4v5M16 4v5',
  characters: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20a6 6 0 0 1 12 0M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14a6 6 0 0 1 3 5.5',
  rulings: 'M12 3v18M5 7h14M5 7l-2.5 6a3 3 0 0 0 5 0zM19 7l-2.5 6a3 3 0 0 0 5 0zM8 21h8',
  invites: 'M3 6h18v12H3zM3 7l9 6 9-6',
  record: 'M6 3h9l4 4v14H6zM9 10h7M9 14h7M9 18h4',
  notes: 'M5 19l1-4 10-10 3 3-10 10zM14 7l3 3M5 21h14',
  bulb: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.3 1 2.1h5c0-.8.4-1.6 1-2.1A6 6 0 0 0 12 3z',
  close: 'M6 6l12 12M18 6L6 18',
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  logout: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10',
  spreadsheet: 'M5 3h10l4 4v14H5zM8 11h8v7H8zM8 14.5h8M12 11v7',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5L20 20',
  plus: 'M12 5v14M5 12h14',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

/**
 * As iniciais de um nome, para o selo de campanhas e personagens: as duas primeiras palavras, ou
 * as duas primeiras letras de um nome só.
 */
export function initials(name: string): string {
  // Por grafema, para uma letra acentuada ou um emoji não se partir ao meio.
  const graphemes = (word: string) => Array.from(new Intl.Segmenter('pt-BR', { granularity: 'grapheme' }).segment(word), (s) => s.segment);
  const words = name.trim().split(/\s+/).filter((w) => w !== '');
  const [first = '', second] = words;
  const letters = second === undefined ? graphemes(first).slice(0, 2) : [graphemes(first)[0] ?? '', graphemes(second)[0] ?? ''];
  return letters.join('').toLocaleUpperCase('pt-BR');
}

/** Uma cor fixa por nome, entre seis, para o selo: o mesmo nome tem sempre a mesma cor. */
export function toneOf(name: string): number {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) % 1_000_003;
  return hash % 6;
}

/**
 * O selo com as iniciais. O nome vem escrito ao lado, então o selo é decorativo: as iniciais são
 * desenhadas pelo CSS (attr), fora do texto da página e do leitor de tela.
 */
export function Avatar({ name }: { name: string }) {
  return <span className={`avatar tone-${String(toneOf(name))}`} data-initials={initials(name)} aria-hidden="true" />;
}
