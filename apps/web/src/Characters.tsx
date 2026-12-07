import { useEffect, useState, type ChangeEvent, type SubmitEvent } from 'react';
import {
  deleteCharacter,
  fetchCharacters,
  saveCharacter,
  searchRules,
  validateSheet,
  type Character,
  type RuleEntry,
  type SaveFailure,
  type SheetReport,
  type SheetValidation,
} from './api.ts';
import { kindLabel, sheetSummary } from './systems/naruto-sns.ts';

type Props = { apiUrl: string; accessToken: string; campaignId: string; campaignName: string; isGm: boolean };

type PickedTechnique = { entryId: string; entryName: string; customName: string; powerLevel: string };

type Save = { status: 'idle' } | { status: 'saving' } | { status: 'saved'; name: string } | { status: 'failed'; failure: SaveFailure };

/** O texto da ficha como JSON; undefined quando está em branco, e null quando não é JSON. */
function parseSheet(text: string): unknown {
  if (text.trim() === '') return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/** A mensagem de por que a API não salvou. */
function failureMessage(failure: SaveFailure): string {
  switch (failure.error) {
    case 'invalid_sheet':
      return 'A ficha está fora do formato. Valide a ficha para ver os problemas.';
    case 'rules_broken':
      return 'A ficha quebra regras de criação e não foi salva:';
    case 'invalid_technique':
      return 'Uma das técnicas não é do sistema desta campanha.';
    case 'forbidden':
      return 'Você não pode salvar este personagem nesta campanha.';
    case 'failed':
      return 'Não foi possível salvar agora. Tente de novo.';
  }
}

/** O relatório da validação: valores calculados, divergências e regras quebradas. */
function ReportView({ report }: { report: SheetReport }) {
  return (
    <div role="group" aria-label="Relatório da ficha">
      {sheetSummary(report.computed).map((line) => (
        <p key={line}>{line}</p>
      ))}
      {report.grantedReason !== undefined && <p>Pontos concedidos pelo mestre: {report.grantedReason}</p>}
      {report.divergences.length === 0 && report.violations.length === 0 && <p>Nenhuma divergência nem regra quebrada.</p>}
      {report.divergences.length > 0 && (
        <ul aria-label="Divergências">
          {report.divergences.map((d) => (
            <li key={d.label}>
              {d.label}: {d.written ?? 'sem total'} na ficha, deveria ser {d.expected ?? 'sem total'}
              {d.note ? ` (${d.note})` : ''}
            </li>
          ))}
        </ul>
      )}
      {report.violations.length > 0 && (
        <ul aria-label="Regras quebradas">
          {report.violations.map((v) => (
            <li key={v.message}>{v.message}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Os personagens de uma campanha: a lista, a exclusão e o formulário para salvar um novo, com a
 * ficha validada pelo módulo do sistema e as técnicas escolhidas no livro (ADR-49, ADR-51).
 */
export function CharactersPanel({ apiUrl, accessToken, campaignId, campaignName, isGm }: Props) {
  const [characters, setCharacters] = useState<Character[] | null>(null);
  const [listError, setListError] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [kind, setKind] = useState<'pc' | 'npc'>('pc');
  const [hidden, setHidden] = useState(false);
  const [sheetText, setSheetText] = useState('');
  const [validation, setValidation] = useState<SheetValidation | 'invalid_json' | 'failed' | null>(null);
  const [techniques, setTechniques] = useState<PickedTechnique[]>([]);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<RuleEntry[] | null>(null);
  const [save, setSave] = useState<Save>({ status: 'idle' });

  async function reload() {
    setCharacters(await fetchCharacters(apiUrl, accessToken, campaignId));
  }

  useEffect(() => {
    let active = true;
    fetchCharacters(apiUrl, accessToken, campaignId).then(
      (list) => { if (active) setCharacters(list); },
      () => { if (active) setListError(true); },
    );
    return () => { active = false; };
  }, [apiUrl, accessToken, campaignId]);

  function onSheetText(text: string) {
    setSheetText(text);
    setValidation(null);
  }

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) onSheetText(await file.text());
  }

  async function validate() {
    const sheet = parseSheet(sheetText);
    if (sheet === null || sheet === undefined) {
      setValidation('invalid_json');
      return;
    }
    try {
      setValidation(await validateSheet(apiUrl, accessToken, campaignId, sheet));
    } catch {
      setValidation('failed');
    }
  }

  async function findTechniques() {
    const text = query.trim();
    if (text === '') return;
    try {
      setFound(await searchRules(apiUrl, accessToken, text));
    } catch {
      setFound([]);
    }
  }

  function addTechnique(entry: RuleEntry) {
    setTechniques((current) => [...current, { entryId: entry.id, entryName: entry.name, customName: '', powerLevel: '' }]);
  }

  function updateTechnique(index: number, change: Partial<PickedTechnique>) {
    setTechniques((current) => current.map((t, i) => (i === index ? { ...t, ...change } : t)));
  }

  async function submit() {
    const sheet = parseSheet(sheetText);
    if (sheet === null) {
      setValidation('invalid_json');
      return;
    }
    setSave({ status: 'saving' });
    const result = await saveCharacter(apiUrl, accessToken, campaignId, {
      name: name.trim(),
      kind,
      visibility: kind === 'npc' && hidden ? 'gm_only' : 'public',
      ...(sheet === undefined ? {} : { sheet }),
      techniques: techniques.map((t) => ({
        entryId: t.entryId,
        ...(t.customName.trim() === '' ? {} : { customName: t.customName.trim() }),
        ...(t.powerLevel === '' ? {} : { powerLevel: Number(t.powerLevel) }),
      })),
    }).catch((): SaveFailure => ({ error: 'failed' }));
    if ('error' in result) {
      setSave({ status: 'failed', failure: result });
      return;
    }
    setSave({ status: 'saved', name: name.trim() });
    setName('');
    setSheetText('');
    setValidation(null);
    setTechniques([]);
    setFound(null);
    setQuery('');
    await reload().catch(() => { setListError(true); });
  }

  function onSubmit(event: SubmitEvent) {
    event.preventDefault();
    if (name.trim() === '' || save.status === 'saving') return;
    void submit();
  }

  async function remove(characterId: string) {
    setConfirming(null);
    try {
      await deleteCharacter(apiUrl, accessToken, campaignId, characterId);
      await reload();
    } catch {
      setListError(true);
    }
  }

  return (
    <div role="group" aria-label={`Personagens de ${campaignName}`}>
      {listError && <p role="alert">Não foi possível carregar ou alterar os personagens.</p>}
      {characters && characters.length === 0 && <p>Nenhum personagem nesta campanha ainda.</p>}
      {characters && characters.length > 0 && (
        <ul aria-label="Personagens">
          {characters.map((c) => (
            <li key={c.id}>
              <strong>{c.name}</strong> · {c.kind === 'pc' ? 'PC' : 'NPC'}
              {c.visibility === 'gm_only' ? ' · oculto' : ''}
              {c.techniques.length > 0 &&
                ` · ${c.techniques
                  .map((t) => `${t.customName ?? t.name}${t.customName ? ` (${t.name})` : ''}${t.powerLevel === null ? '' : `, nível ${String(t.powerLevel)}`}`)
                  .join('; ')}`}
              {(c.ownedByMe || isGm) &&
                (confirming === c.id ? (
                  <>
                    {' '}
                    <button type="button" onClick={() => void remove(c.id)}>Confirmar exclusão</button>
                    <button type="button" onClick={() => { setConfirming(null); }}>Cancelar</button>
                  </>
                ) : (
                  <>
                    {' '}
                    <button type="button" onClick={() => { setConfirming(c.id); }}>Excluir</button>
                  </>
                ))}
            </li>
          ))}
        </ul>
      )}

      <form aria-label="Salvar personagem" onSubmit={onSubmit}>
        <label>
          Nome do personagem
          <input type="text" required maxLength={120} value={name} onChange={(e) => { setName(e.target.value); }} />
        </label>
        {isGm && (
          <>
            <label>
              Tipo
              <select value={kind} onChange={(e) => { setKind(e.target.value === 'npc' ? 'npc' : 'pc'); }}>
                <option value="pc">PC (meu personagem)</option>
                <option value="npc">NPC</option>
              </select>
            </label>
            {kind === 'npc' && (
              <label>
                <input type="checkbox" checked={hidden} onChange={(e) => { setHidden(e.target.checked); }} /> Oculto dos jogadores
              </label>
            )}
          </>
        )}
        <label>
          Ficha (JSON)
          <textarea rows={8} spellCheck={false} value={sheetText} onChange={(e) => { onSheetText(e.target.value); }} />
        </label>
        <label>
          Carregar ficha de um arquivo
          <input type="file" accept=".json,application/json" onChange={(e) => void onFile(e)} />
        </label>
        <button type="button" onClick={() => void validate()}>Validar ficha</button>
        {validation === 'invalid_json' && <p role="alert">A ficha não é um JSON válido.</p>}
        {validation === 'failed' && <p role="alert">Não foi possível validar agora. Tente de novo.</p>}
        {typeof validation === 'object' && validation !== null && !validation.ok && (
          <ul aria-label="Problemas de formato">
            {validation.problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
        {typeof validation === 'object' && validation !== null && validation.ok && <ReportView report={validation.report} />}

        <fieldset>
          <legend>Técnicas</legend>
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
                  void findTechniques();
                }
              }}
            />
          </label>
          <button type="button" onClick={() => void findTechniques()}>Buscar técnica</button>
          {found && found.length === 0 && <p>Nenhuma entrada encontrada.</p>}
          {found && found.length > 0 && (
            <ul aria-label="Entradas encontradas">
              {found.map((entry) => (
                <li key={entry.id}>
                  {entry.name} · {kindLabel(entry.kind)} · {entry.source}{' '}
                  <button type="button" onClick={() => { addTechnique(entry); }}>Adicionar</button>
                </li>
              ))}
            </ul>
          )}
          {techniques.length > 0 && (
            <ul aria-label="Técnicas do personagem">
              {techniques.map((t, index) => (
                <li key={`${t.entryId}-${String(index)}`}>
                  {t.entryName}{' '}
                  <label>
                    Nome personalizado
                    <input type="text" maxLength={120} value={t.customName} onChange={(e) => { updateTechnique(index, { customName: e.target.value }); }} />
                  </label>
                  <label>
                    Nível do poder
                    <input type="number" min={1} max={20} value={t.powerLevel} onChange={(e) => { updateTechnique(index, { powerLevel: e.target.value }); }} />
                  </label>
                  <button type="button" onClick={() => { setTechniques((current) => current.filter((_, i) => i !== index)); }}>Remover</button>
                </li>
              ))}
            </ul>
          )}
        </fieldset>

        <button type="submit" disabled={save.status === 'saving'}>Salvar personagem</button>
        {save.status === 'saved' && <p role="status">Personagem “{save.name}” salvo.</p>}
        {save.status === 'failed' && (
          <div role="alert">
            <p>{failureMessage(save.failure)}</p>
            {save.failure.error === 'rules_broken' && (
              <ul>
                {save.failure.violations.map((v) => (
                  <li key={v.message}>{v.message}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </form>
    </div>
  );
}
