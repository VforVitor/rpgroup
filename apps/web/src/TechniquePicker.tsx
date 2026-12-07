import { useState } from 'react';
import { searchRules, type NewTechnique, type RuleEntry } from './api.ts';
import { kindLabel } from './systems/naruto-sns.ts';

export type PickedTechnique = { entryId: string; entryName: string; customName: string; powerLevel: string };

/** As técnicas escolhidas no formato que a API recebe: campos em branco ficam de fora. */
export function toNewTechniques(picked: PickedTechnique[]): NewTechnique[] {
  return picked.map((t) => ({
    entryId: t.entryId,
    ...(t.customName.trim() === '' ? {} : { customName: t.customName.trim() }),
    ...(t.powerLevel === '' ? {} : { powerLevel: Number(t.powerLevel) }),
  }));
}

type Props = {
  apiUrl: string;
  accessToken: string;
  legend: string;
  picked: PickedTechnique[];
  onChange: (picked: PickedTechnique[]) => void;
};

/** Busca técnicas no livro e monta a lista escolhida, com nome personalizado e nível do poder. */
export function TechniquePicker({ apiUrl, accessToken, legend, picked, onChange }: Props) {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<RuleEntry[] | null>(null);

  async function find() {
    const text = query.trim();
    if (text === '') return;
    try {
      setFound(await searchRules(apiUrl, accessToken, text));
    } catch {
      setFound([]);
    }
  }

  function update(index: number, change: Partial<PickedTechnique>) {
    onChange(picked.map((t, i) => (i === index ? { ...t, ...change } : t)));
  }

  return (
    <fieldset>
      <legend>{legend}</legend>
      <label>
        Buscar técnica no livro
        <input
          type="search"
          maxLength={100}
          value={query}
          onChange={(e) => { setQuery(e.target.value); }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void find();
            }
          }}
        />
      </label>
      <button type="button" onClick={() => void find()}>Buscar técnica</button>
      {found && found.length === 0 && <p>Nenhuma entrada encontrada.</p>}
      {found && found.length > 0 && (
        <ul aria-label="Entradas encontradas">
          {found.map((entry) => (
            <li key={entry.id}>
              {entry.name} · {kindLabel(entry.kind)} · {entry.source}{' '}
              <button type="button" onClick={() => { onChange([...picked, { entryId: entry.id, entryName: entry.name, customName: '', powerLevel: '' }]); }}>
                Adicionar
              </button>
            </li>
          ))}
        </ul>
      )}
      {picked.length > 0 && (
        <ul aria-label="Técnicas do personagem">
          {picked.map((t, index) => (
            <li key={`${t.entryId}-${String(index)}`}>
              {t.entryName}{' '}
              <label>
                Nome personalizado
                <input type="text" maxLength={120} value={t.customName} onChange={(e) => { update(index, { customName: e.target.value }); }} />
              </label>
              <label>
                Nível do poder
                <input type="number" min={1} max={20} value={t.powerLevel} onChange={(e) => { update(index, { powerLevel: e.target.value }); }} />
              </label>
              <button type="button" onClick={() => { onChange(picked.filter((_, i) => i !== index)); }}>Remover</button>
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}
