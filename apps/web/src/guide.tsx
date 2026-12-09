import type { ReactNode } from 'react';

/**
 * Leitor do guia da mesa (docs/guia-da-mesa.md) para a página Ajuda, sem dependência. Cobre só o
 * Markdown que o guia usa: títulos, parágrafos, citação, listas (numeradas, com itens dentro de
 * itens e parágrafos dentro de um item), negrito, código e endereços https. Vira elementos React,
 * nunca HTML: o texto é do repositório, mas nada dele é interpretado pelo navegador.
 */

export type Block =
  | { type: 'heading'; level: 1 | 2 | 3; text: string; id: string }
  | { type: 'paragraph'; text: string }
  | { type: 'quote'; text: string }
  | { type: 'list'; ordered: boolean; items: ListItem[] };

export type ListItem = { text: string; blocks: Block[] };

/** O id de um título: minúsculas, sem acento, com hífens ("Revisar e aprovar" → "revisar-e-aprovar"). */
export function slugify(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const ITEM = /^( *)([-*]|\d+\.) +(.*)$/;
const indentOf = (line: string) => line.length - line.trimStart().length;

/** Lê o guia em blocos. */
export function parseGuide(text: string): Block[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  let i = 0;

  /** Lê blocos enquanto as linhas tiverem pelo menos este recuo. */
  function blocks(minIndent: number): Block[] {
    const out: Block[] = [];
    while (i < lines.length) {
      const line = lines[i] ?? '';
      // Uma linha em branco só separa blocos. Dentro de um item, o que vem depois continua nele se
      // estiver recuado; sem recuo, volta para fora (a linha seguinte encerra o item).
      if (line.trim() === '') {
        i++;
        continue;
      }
      if (indentOf(line) < minIndent) return out;
      const content = line.trim();
      const heading = /^(#{1,3}) +(.*)$/.exec(content);
      if (heading?.[1] !== undefined && heading[2] !== undefined) {
        const level = heading[1].length as 1 | 2 | 3;
        out.push({ type: 'heading', level, text: heading[2], id: slugify(heading[2]) });
        i++;
      } else if (content.startsWith('>')) {
        const parts: string[] = [];
        while (i < lines.length && (lines[i] ?? '').trim().startsWith('>')) {
          parts.push((lines[i] ?? '').trim().replace(/^> ?/, ''));
          i++;
        }
        out.push({ type: 'quote', text: parts.join(' ') });
      } else if (ITEM.test(line)) {
        out.push(list(indentOf(line)));
      } else {
        const parts: string[] = [];
        while (i < lines.length) {
          const current = lines[i] ?? '';
          if (current.trim() === '' || ITEM.test(current) || /^\s*(#|>)/.test(current) || indentOf(current) < minIndent) break;
          parts.push(current.trim());
          i++;
        }
        out.push({ type: 'paragraph', text: parts.join(' ') });
      }
    }
    return out;
  }

  /** Lê uma lista cujos itens têm este recuo. */
  function list(indent: number): Block {
    const first = ITEM.exec(lines[i] ?? '');
    const ordered = first?.[2] !== undefined && /\d/.test(first[2]);
    const items: ListItem[] = [];
    while (i < lines.length) {
      const match = ITEM.exec(lines[i] ?? '');
      if (!match || match[1]?.length !== indent || /\d/.test(match[2] ?? '') !== ordered) break;
      const marker = indent + (match[2] ?? '').length + 1;
      const parts = [match[3] ?? ''];
      i++;
      // O texto do item pode continuar na linha de baixo, recuado.
      while (i < lines.length) {
        const current = lines[i] ?? '';
        if (current.trim() === '' || ITEM.test(current) || indentOf(current) < marker) break;
        parts.push(current.trim());
        i++;
      }
      // O que vem recuado embaixo (outra lista, um parágrafo) fica dentro do item. As linhas em branco
      // são consumidas aí, então uma linha em branco entre dois itens não encerra a lista.
      items.push({ text: parts.join(' '), blocks: blocks(indent + 2) });
    }
    return { type: 'list', ordered, items };
  }

  return blocks(0);
}

const INLINE = /(\*\*[^*]+\*\*|`[^`]+`|https:\/\/[^\s)]+[^\s).,;:])/g;

/** Negrito, código e endereços https dentro de um texto. */
export function renderInline(text: string): ReactNode[] {
  return text.split(INLINE).map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) return <strong key={index}>{part.slice(2, -2)}</strong>;
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) return <code key={index}>{part.slice(1, -1)}</code>;
    if (part.startsWith('https://')) {
      return (
        <a key={index} href={part} rel="noopener noreferrer">
          {part}
        </a>
      );
    }
    return part;
  });
}

/** O id do título na página, para os links das dicas e do índice. */
export const sectionId = (slug: string) => `guia-${slug}`;

export function GuideBlocks({ blocks }: { blocks: Block[] }) {
  return (
    <>
      {blocks.map((block, index) => {
        switch (block.type) {
          case 'heading': {
            const Tag = block.level === 1 ? 'h1' : block.level === 2 ? 'h2' : 'h3';
            return (
              <Tag key={index} id={sectionId(block.id)} tabIndex={-1}>
                {renderInline(block.text)}
              </Tag>
            );
          }
          case 'paragraph':
            return <p key={index}>{renderInline(block.text)}</p>;
          case 'quote':
            return <blockquote key={index}>{renderInline(block.text)}</blockquote>;
          case 'list': {
            const Tag = block.ordered ? 'ol' : 'ul';
            return (
              <Tag key={index}>
                {block.items.map((item, k) => (
                  <li key={k}>
                    {renderInline(item.text)}
                    {item.blocks.length > 0 && <GuideBlocks blocks={item.blocks} />}
                  </li>
                ))}
              </Tag>
            );
          }
        }
      })}
    </>
  );
}
