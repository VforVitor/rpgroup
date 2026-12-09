import { useEffect } from 'react';
import guideText from '../../../docs/guia-da-mesa.md?raw';
import { GuideBlocks, parseGuide, sectionId, type Block } from './guide.tsx';
import { Icon } from './icons.tsx';
import { paths } from './router.ts';

/**
 * A página Ajuda: o guia da mesa, o mesmo arquivo do repositório (docs/guia-da-mesa.md), lido no
 * build. Assim o guia e o app não se desencontram. O índice leva a cada seção, e as dicas das
 * outras telas abrem direto na seção certa (#/ajuda/<seção>).
 */

const blocks = parseGuide(guideText);

/** O título do guia vira o título da página; o resto vem como está. */
const body = blocks.filter((b) => !(b.type === 'heading' && b.level === 1));

type Section = { id: string; title: string; topics: { id: string; title: string }[] };

function outline(all: Block[]): Section[] {
  const sections: Section[] = [];
  for (const block of all) {
    if (block.type !== 'heading') continue;
    if (block.level === 2) sections.push({ id: block.id, title: block.text, topics: [] });
    else if (block.level === 3) sections.at(-1)?.topics.push({ id: block.id, title: block.text });
  }
  return sections;
}

const sections = outline(body);

export function HelpPage({ section }: { section: string | null }) {
  useEffect(() => {
    if (section === null) return;
    const target = document.getElementById(sectionId(section));
    // Foco no título: o leitor de tela anuncia a seção, e a página rola até ela.
    target?.focus();
    target?.scrollIntoView({ block: 'start' });
  }, [section]);

  return (
    <section aria-labelledby="ajuda-titulo" className="help">
      <header>
        <h1 id="ajuda-titulo">Ajuda</h1>
        <p className="muted">Como usar o app na mesa, para o mestre e para os jogadores.</p>
      </header>
      <nav aria-label="Seções do guia" className="help-index">
        {sections.map((s) => (
          <div key={s.id}>
            <a href={paths.ajuda(s.id)} className="help-section">
              {s.title}
              <Icon name="next" size={16} />
            </a>
            {s.topics.length > 0 && (
              <ul>
                {s.topics.map((t) => (
                  <li key={t.id}>
                    <a href={paths.ajuda(t.id)}>{t.title}</a>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </nav>
      <article className="guide reading">
        <GuideBlocks blocks={body} />
      </article>
    </section>
  );
}
