import { useEffect, useState, type ChangeEvent, type SubmitEvent } from 'react';
import { deleteCharacter, fetchCharacters, saveCharacter, validateSheet, type Character, type SaveFailure, type SheetValidation } from './api.ts';
import { ChangeForm, HistoryView, techniqueLabel } from './CharacterChanges.tsx';
import { parseSheet, ReportView } from './SheetReport.tsx';
import { EmptyState, Hint } from './Hint.tsx';
import { GrantedPointsFields, XlsxImport } from './systems/naruto-sns-sheet-tools.tsx';
import { Avatar, Icon } from './icons.tsx';
import { TechniquePicker, toNewTechniques, type PickedTechnique } from './TechniquePicker.tsx';

type Props = { apiUrl: string; accessToken: string; campaignId: string; campaignName: string; isGm: boolean };

type Save = { status: 'idle' } | { status: 'saving' } | { status: 'saved'; name: string } | { status: 'failed'; failure: SaveFailure };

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

/**
 * Os personagens de uma campanha: a lista, a exclusão, as mudanças com histórico (ADR-54) e o
 * formulário para salvar um novo, com a ficha validada pelo módulo do sistema e as técnicas
 * escolhidas no livro (ADR-49, ADR-51).
 */
export function CharactersPanel({ apiUrl, accessToken, campaignId, campaignName, isGm }: Props) {
  const [characters, setCharacters] = useState<Character[] | null>(null);
  const [listError, setListError] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [open, setOpen] = useState<{ id: string; view: 'change' | 'history' } | null>(null);
  const [changed, setChanged] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [kind, setKind] = useState<'pc' | 'npc'>('pc');
  const [hidden, setHidden] = useState(false);
  const [sheetText, setSheetText] = useState('');
  const [validation, setValidation] = useState<SheetValidation | 'invalid_json' | 'failed' | null>(null);
  const [techniques, setTechniques] = useState<PickedTechnique[]>([]);
  const [pickerKey, setPickerKey] = useState(0);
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

  /** Valida a ficha; depois de importar, valida o texto novo antes de o estado atualizar. */
  async function validate(text = sheetText) {
    const sheet = parseSheet(text);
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
      techniques: toNewTechniques(techniques),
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
    setPickerKey((k) => k + 1);
    await reload().catch(() => { setListError(true); });
  }

  function onSubmit(event: SubmitEvent) {
    event.preventDefault();
    if (name.trim() === '' || save.status === 'saving') return;
    void submit();
  }

  function toggle(id: string, view: 'change' | 'history') {
    setChanged(null);
    setOpen((current) => (current?.id === id && current.view === view ? null : { id, view }));
  }

  async function onChanged(character: Character) {
    setOpen(null);
    setChanged(character.name);
    await reload().catch(() => { setListError(true); });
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
      {changed !== null && <p role="status">Mudança em “{changed}” salva.</p>}
      <Hint id="personagens" help="salvar-o-seu-personagem">
        Tem a ficha na planilha Excel da mesa? Importe em “Salvar um personagem”: o app preenche e confere a ficha.
      </Hint>
      {characters && characters.length === 0 && (
        <EmptyState icon="characters" title="Salve o primeiro personagem">
          Nenhum personagem nesta campanha ainda.
        </EmptyState>
      )}
      {characters && characters.length > 0 && (
        <ul aria-label="Personagens" className="cards">
          {characters.map((c) => (
            <li key={c.id}>
              <Avatar name={c.name} />
              <div className="card-body">
              <p className="card-title">
                <strong>{c.name}</strong> · <span className={`kind kind-${c.kind}`}>{c.kind === 'pc' ? 'PC' : 'NPC'}</span>
                {c.visibility === 'gm_only' ? ' · ' : ''}
                {c.visibility === 'gm_only' && <span className="badge hidden">oculto</span>}
              </p>
              {c.stats !== null && (
                <p className="stats">
                  {c.stats.map((stat) => (
                    <span key={stat.label} className="stat">
                      {stat.label} <strong>{stat.value}</strong>
                    </span>
                  ))}
                </p>
              )}
              {c.techniques.length > 0 && (
                <p className="meta">{c.techniques.map(techniqueLabel).join('; ')}</p>
              )}
              <div className="actions">
              {(c.ownedByMe || isGm) && (
                <>
                  {' '}
                  <button type="button" aria-expanded={open?.id === c.id && open.view === 'change'} onClick={() => { toggle(c.id, 'change'); }}>
                    Mudar ficha
                  </button>
                </>
              )}{' '}
              <button type="button" aria-expanded={open?.id === c.id && open.view === 'history'} onClick={() => { toggle(c.id, 'history'); }}>
                Histórico
              </button>
              {(c.ownedByMe || isGm) &&
                (confirming === c.id ? (
                  <>
                    {' '}
                    <button type="button" className="danger-confirm" onClick={() => void remove(c.id)}>Confirmar exclusão</button>
                    <button type="button" onClick={() => { setConfirming(null); }}>Cancelar</button>
                  </>
                ) : (
                  <>
                    {' '}
                    <button type="button" className="danger" onClick={() => { setConfirming(c.id); }}>Excluir</button>
                  </>
                ))}
              </div>
              {open?.id === c.id && open.view === 'change' && (
                <ChangeForm
                  apiUrl={apiUrl}
                  accessToken={accessToken}
                  campaignId={campaignId}
                  characterId={c.id}
                  characterName={c.name}
                  onSaved={() => void onChanged(c)}
                  onCancel={() => { setOpen(null); }}
                />
              )}
              {open?.id === c.id && open.view === 'history' && (
                <HistoryView apiUrl={apiUrl} accessToken={accessToken} campaignId={campaignId} characterId={c.id} characterName={c.name} />
              )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <details className="create">
        <summary>
          <Icon name="plus" size={18} />
          Salvar um personagem
        </summary>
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
        <XlsxImport
          sheetText={sheetText}
          onImported={(text) => {
            onSheetText(text);
            void validate(text);
          }}
        />
        <label>
          Ficha (JSON)
          <textarea rows={8} spellCheck={false} value={sheetText} onChange={(e) => { onSheetText(e.target.value); }} />
        </label>
        <label>
          Carregar ficha de um arquivo
          <input type="file" accept=".json,application/json" onChange={(e) => void onFile(e)} />
        </label>
        <GrantedPointsFields sheetText={sheetText} onSheetText={onSheetText} />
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

        <TechniquePicker key={pickerKey} apiUrl={apiUrl} accessToken={accessToken} legend="Técnicas" picked={techniques} onChange={setTechniques} />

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
      </details>
    </div>
  );
}
