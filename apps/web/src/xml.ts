/**
 * Leitor de XML mínimo, só para as partes de uma planilha .xlsx (ADR-31, atualização de dezembro
 * de 2026). Existe para que o arquivo escolhido pelo usuário nunca passe por um parser de HTML ou
 * XML do navegador (DOMParser): aqui ele vira só strings e objetos simples, sem DOM, sem DTD, sem
 * entidades externas e sem nada que o navegador interprete.
 *
 * Cobre o que o formato usa: elementos, atributos, texto, as cinco entidades do XML, referências
 * numéricas, CDATA, comentários, instruções de processamento e prefixos de namespace. DOCTYPE é
 * recusado. Qualquer coisa malformada vira XmlError.
 */

export type XmlElement = {
  /** O nome como está no arquivo, com prefixo se houver ("r:id", "c"). */
  name: string;
  attributes: ReadonlyMap<string, string>;
  /** Prefixo → namespace, com os herdados dos elementos de fora; "" é o namespace padrão. */
  namespaces: ReadonlyMap<string, string>;
  children: (XmlElement | string)[];
};

export class XmlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'XmlError';
  }
}

/** Uma planilha de verdade não passa de poucas dezenas de níveis. */
const MAX_DEPTH = 256;

const ENTITIES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** Troca as entidades do texto pelos caracteres. Um "&" solto ou uma entidade desconhecida é erro. */
function decode(text: string): string {
  let out = '';
  let from = 0;
  for (let amp = text.indexOf('&'); amp >= 0; amp = text.indexOf('&', from)) {
    const semi = text.indexOf(';', amp);
    if (semi < 0) throw new XmlError('Entidade sem ";".');
    const name = text.slice(amp + 1, semi);
    let char: string;
    if (name.startsWith('#')) {
      const hex = name.startsWith('#x');
      const digits = name.slice(hex ? 2 : 1);
      if (!(hex ? /^[0-9a-fA-F]{1,6}$/ : /^[0-9]{1,7}$/).test(digits)) throw new XmlError('Referência numérica inválida.');
      const code = Number.parseInt(digits, hex ? 16 : 10);
      if (code === 0 || code > 0x10ffff) throw new XmlError('Referência numérica inválida.');
      char = String.fromCodePoint(code);
    } else {
      const known = ENTITIES[name];
      if (known === undefined) throw new XmlError('Entidade desconhecida.');
      char = known;
    }
    out += text.slice(from, amp) + char;
    from = semi + 1;
  }
  return out + text.slice(from);
}

const isSpace = (c: string | undefined) => c === ' ' || c === '\t' || c === '\n' || c === '\r';
/** Fim de um nome de elemento ou de atributo. */
const endsName = (c: string | undefined) => c === undefined || isSpace(c) || c === '/' || c === '>' || c === '=' || c === '<' || c === '"' || c === "'";

/** Lê o documento e devolve o elemento raiz. */
export function parseXml(text: string): XmlElement {
  // Um BOM no começo é texto fora da raiz, e trim() o trata como espaço.
  let i = 0;
  const stack: XmlElement[] = [];
  let root: XmlElement | null = null;

  const skipTo = (marker: string) => {
    const end = text.indexOf(marker, i);
    if (end < 0) throw new XmlError('Documento incompleto.');
    const inside = text.slice(i, end);
    i = end + marker.length;
    return inside;
  };
  const readName = () => {
    const start = i;
    while (!endsName(text[i])) i++;
    if (i === start) throw new XmlError('Nome vazio.');
    return text.slice(start, i);
  };
  const skipSpaces = () => {
    while (isSpace(text[i])) i++;
  };

  while (i < text.length) {
    const top = stack.at(-1);
    if (text[i] !== '<') {
      const end = text.indexOf('<', i);
      const raw = text.slice(i, end < 0 ? text.length : end);
      i = end < 0 ? text.length : end;
      if (top) top.children.push(decode(raw));
      else if (raw.trim() !== '') throw new XmlError('Texto fora do elemento raiz.');
      continue;
    }
    if (text.startsWith('<?', i)) {
      i += 2;
      skipTo('?>');
    } else if (text.startsWith('<!--', i)) {
      i += 4;
      skipTo('-->');
    } else if (text.startsWith('<![CDATA[', i)) {
      i += 9;
      const data = skipTo(']]>');
      if (!top) throw new XmlError('CDATA fora do elemento raiz.');
      top.children.push(data);
    } else if (text.startsWith('<!', i)) {
      // DOCTYPE e declarações: uma planilha não tem, e recusar evita entidades definidas no arquivo.
      throw new XmlError('O documento tem uma declaração que o leitor não aceita.');
    } else if (text.startsWith('</', i)) {
      i += 2;
      const name = readName();
      skipSpaces();
      if (text[i] !== '>') throw new XmlError('Fechamento malformado.');
      i++;
      if (!top || top.name !== name) throw new XmlError('Fechamento sem abertura.');
      stack.pop();
    } else {
      i++;
      const name = readName();
      const attributes = new Map<string, string>();
      let selfClosing = false;
      for (;;) {
        const before = i;
        skipSpaces();
        if (text.startsWith('/>', i)) {
          i += 2;
          selfClosing = true;
          break;
        }
        if (text[i] === '>') {
          i++;
          break;
        }
        if (i === before) throw new XmlError('Atributo sem espaço antes.');
        const attribute = readName();
        skipSpaces();
        if (text[i] !== '=') throw new XmlError('Atributo sem valor.');
        i++;
        skipSpaces();
        const quote = text[i];
        if (quote !== '"' && quote !== "'") throw new XmlError('Valor de atributo sem aspas.');
        i++;
        const value = skipTo(quote);
        if (value.includes('<')) throw new XmlError('"<" num valor de atributo.');
        if (attributes.has(attribute)) throw new XmlError('Atributo repetido.');
        attributes.set(attribute, decode(value));
      }

      const declared = [...attributes]
        .filter(([attribute]) => attribute === 'xmlns' || attribute.startsWith('xmlns:'))
        .map(([attribute, value]): [string, string] => [attribute === 'xmlns' ? '' : attribute.slice(6), value]);
      const inherited: ReadonlyMap<string, string> = top?.namespaces ?? new Map();
      const namespaces = declared.length === 0 ? inherited : new Map([...inherited, ...declared]);

      const element: XmlElement = { name, attributes, namespaces, children: [] };
      if (top) top.children.push(element);
      else if (root) throw new XmlError('Mais de um elemento raiz.');
      else root = element;
      if (!selfClosing) {
        if (stack.length >= MAX_DEPTH) throw new XmlError('Elementos aninhados demais.');
        stack.push(element);
      }
    }
  }
  if (!root || stack.length > 0) throw new XmlError('Documento incompleto.');
  return root;
}

/** Os elementos com esse nome, o próprio incluído, na ordem do documento. */
export function elementsByName(element: XmlElement, name: string): XmlElement[] {
  const found: XmlElement[] = [];
  const pending: XmlElement[] = [element];
  for (let next = pending.pop(); next; next = pending.pop()) {
    if (next.name === name) found.push(next);
    for (let k = next.children.length - 1; k >= 0; k--) {
      const child = next.children[k];
      if (typeof child !== 'string' && child !== undefined) pending.push(child);
    }
  }
  return found;
}

export function attribute(element: XmlElement, name: string): string | null {
  return element.attributes.get(name) ?? null;
}

/** Um atributo pelo namespace e pelo nome local, qualquer que seja o prefixo usado no arquivo. */
export function attributeNS(element: XmlElement, namespace: string, local: string): string | null {
  for (const [name, value] of element.attributes) {
    const colon = name.indexOf(':');
    if (colon < 0 || name.slice(colon + 1) !== local) continue;
    const prefix = name.slice(0, colon);
    if (element.namespaces.get(prefix) === namespace) return value;
  }
  return null;
}

/** Todo o texto dentro do elemento, na ordem. */
export function textContent(element: XmlElement): string {
  let out = '';
  const pending: (XmlElement | string)[] = [element];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    if (typeof next === 'string') {
      out += next;
      continue;
    }
    for (let k = next.children.length - 1; k >= 0; k--) {
      const child = next.children[k];
      if (child !== undefined) pending.push(child);
    }
  }
  return out;
}
