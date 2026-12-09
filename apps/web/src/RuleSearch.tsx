import { useState, type SubmitEvent } from 'react';
import { Hint } from './Hint.tsx';
import { searchRules, type RuleEntry } from './api.ts';
import { NoteText } from './Notes.tsx';
import { displayFields, kindLabel } from './systems/naruto-sns.ts';

type State =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'done'; query: string; results: RuleEntry[] }
  | { status: 'error' };

/**
 * Busca direta no livro (sem LLM). Busca ao enviar, não a cada letra: menos requisições e
 * resultados que não pulam enquanto se digita no celular.
 */
export function RuleSearch({ apiUrl, accessToken }: { apiUrl: string; accessToken: string }) {
  const [query, setQuery] = useState('');
  const [state, setState] = useState<State>({ status: 'idle' });

  async function search(text: string) {
    setState({ status: 'loading' });
    try {
      setState({ status: 'done', query: text, results: await searchRules(apiUrl, accessToken, text) });
    } catch {
      setState({ status: 'error' });
    }
  }

  function onSubmit(event: SubmitEvent) {
    event.preventDefault();
    const text = query.trim();
    if (text === '' || state.status === 'loading') return;
    void search(text);
  }

  return (
    <section aria-labelledby="busca-titulo">
      <h1 id="busca-titulo">Livro</h1>
      <Hint id="livro" help="buscar-no-livro">
        Busque por palavras do nome ou do texto da regra, como “canhão” ou “esquiva”. Se o mestre decidiu algo sobre a regra, a decisão aparece antes do texto do livro.
      </Hint>
      <form role="search" onSubmit={onSubmit}>
        <label>
          Buscar no livro
          <input
            type="search"
            enterKeyHint="search"
            maxLength={100}
            value={query}
            onChange={(e) => { setQuery(e.target.value); }}
          />
        </label>
        <button type="submit" disabled={state.status === 'loading'}>Buscar</button>
      </form>
      {state.status === 'loading' && <p role="status">Buscando…</p>}
      {state.status === 'error' && <p role="alert">Não foi possível buscar agora. Tente de novo.</p>}
      {state.status === 'done' && state.results.length === 0 && (
        <p role="status">Nada encontrado para “{state.query}”.</p>
      )}
      {state.status === 'done' && state.results.length > 0 && (
        <ol aria-label="Resultados">
          {state.results.map((entry, index) => (
            <li key={entry.id}>
              <Entry entry={entry} open={index === 0} />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function Entry({ entry, open }: { entry: RuleEntry; open: boolean }) {
  const fields = displayFields(entry.data);
  return (
    <details open={open}>
      <summary>
        <strong>{entry.name}</strong> · {kindLabel(entry.kind)} · {entry.source}
        {entry.rulings.length > 0 && ' · com decisão do mestre'}
      </summary>
      {/*
        A decisão do mestre vem antes do livro: dentro da campanha, ela prevalece (ADR-35). Cada uma
        diz de qual campanha é, porque vale só nela.
      */}
      {entry.rulings.length > 0 && (
        <section aria-label="Decisões do mestre">
          {entry.rulings.map((ruling, i) => (
            // A lista vem pronta da busca e não muda de ordem: o índice serve de chave.
            <div key={i}>
              <p>
                <strong>Decisão do mestre em {ruling.campaign}</strong> (vale sobre o texto do livro nessa campanha)
              </p>
              <p>{ruling.question}</p>
              <NoteText content={ruling.ruling} />
            </div>
          ))}
        </section>
      )}
      {entry.techniques.length > 0 && (
        <p>
          Técnica de personagem:{' '}
          {entry.techniques.map(({ customName, character }) => `${customName} (${character})`).join(', ')}
        </p>
      )}
      {fields.length > 0 && (
        <dl>
          {fields.map(({ label, value }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {/*
        Só texto: o React escapa tudo, e nada do livro vira HTML nem carrega recurso externo.
        As quebras de linha viram <br>, sem estilo inline, que a CSP (style-src 'self') não permite.
      */}
      {entry.rulings.length > 0 && <p>Texto do livro:</p>}
      <p className="reading">
        {entry.body.split('\n').map((line, i) => (
          <span key={i}>
            {i > 0 && <br />}
            {line}
          </span>
        ))}
      </p>
    </details>
  );
}
