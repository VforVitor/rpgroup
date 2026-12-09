import { useEffect, useState, type SubmitEvent } from 'react';
import {
  applyChange,
  fetchChanges,
  fetchCharacter,
  fetchSessions,
  validateSheet,
  type ChangedTechnique,
  type ChangeFailure,
  type CharacterChange,
  type CharacterDetails,
  type Session,
  type SheetValidation,
} from './api.ts';
import { parseSheet, ReportView } from './SheetReport.tsx';
import { GrantedPointsFields, XlsxImport } from './systems/naruto-sns-sheet-tools.tsx';
import { TechniquePicker, toNewTechniques, type PickedTechnique } from './TechniquePicker.tsx';

/** "Kaminari Dama (Canhão), nível 1": o nome personalizado, a entrada do livro e o nível. */
export function techniqueLabel(t: { name: string | null; customName: string | null; powerLevel: number | null }): string {
  const name = t.customName ?? t.name ?? 'técnica do livro';
  const entry = t.customName !== null && t.name !== null ? ` (${t.name})` : '';
  return `${name}${entry}${t.powerLevel === null ? '' : `, nível ${String(t.powerLevel)}`}`;
}

export type SheetDifference = { path: string; before: unknown; after: unknown };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Os campos da ficha, achatados: "attributes.agility" → 3. Listas contam como um valor só. */
function flatten(value: unknown, prefix: string, out: Map<string, unknown>) {
  if (!isPlainObject(value)) {
    if (prefix !== '') out.set(prefix, value);
    return;
  }
  for (const [key, inner] of Object.entries(value)) flatten(inner, prefix === '' ? key : `${prefix}.${key}`, out);
}

/**
 * O que mudou entre duas fichas, campo a campo. Não depende do sistema de regras: compara o JSON
 * guardado, com os nomes dos campos como estão na ficha.
 */
export function sheetDiff(before: unknown, after: unknown): SheetDifference[] {
  const a = new Map<string, unknown>();
  const b = new Map<string, unknown>();
  flatten(before, '', a);
  flatten(after, '', b);
  const paths = [...new Set([...b.keys(), ...a.keys()])];
  return paths
    .filter((path) => JSON.stringify(a.get(path)) !== JSON.stringify(b.get(path)))
    .map((path) => ({ path, before: a.get(path), after: b.get(path) }));
}

function show(value: unknown): string {
  if (value === undefined) return '—';
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.length === 0 ? '(vazio)' : value.map((v) => (typeof v === 'string' ? v : JSON.stringify(v))).join(', ');
  return JSON.stringify(value);
}

function changeFailureMessage(failure: ChangeFailure): string {
  switch (failure.error) {
    case 'invalid_sheet':
      return 'A ficha está fora do formato:';
    case 'rules_broken':
      return 'A ficha quebra regras de criação e a mudança não foi salva:';
    case 'not_found':
      return 'Você não pode mudar este personagem.';
    case 'invalid_change':
      return 'A mudança foi recusada. Confira as técnicas escolhidas.';
    case 'invalid_session':
      return 'A sessão escolhida não existe mais. Feche e abra o formulário de novo.';
    case 'failed':
      return 'Não foi possível salvar agora. Tente de novo.';
  }
}

type FormProps = {
  apiUrl: string;
  accessToken: string;
  campaignId: string;
  characterId: string;
  characterName: string;
  onSaved: () => void;
  onCancel: () => void;
};

type Status = { status: 'idle' } | { status: 'saving' } | { status: 'nothing' } | { status: 'failed'; failure: ChangeFailure };

/**
 * Mudar a ficha de um personagem (ADR-54): a ficha atual para editar, validada pelo módulo do
 * sistema, técnicas para tirar e acrescentar, a sessão e o motivo. A API grava a mudança e o
 * histórico juntos.
 */
export function ChangeForm({ apiUrl, accessToken, campaignId, characterId, characterName, onSaved, onCancel }: FormProps) {
  const [details, setDetails] = useState<CharacterDetails | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [sheetText, setSheetText] = useState('');
  const [validation, setValidation] = useState<SheetValidation | 'invalid_json' | 'failed' | null>(null);
  const [sessionId, setSessionId] = useState('');
  const [reason, setReason] = useState('');
  const [removing, setRemoving] = useState<string[]>([]);
  const [adding, setAdding] = useState<PickedTechnique[]>([]);
  const [status, setStatus] = useState<Status>({ status: 'idle' });

  useEffect(() => {
    let active = true;
    Promise.all([fetchCharacter(apiUrl, accessToken, campaignId, characterId), fetchSessions(apiUrl, accessToken, campaignId)]).then(
      ([character, list]) => {
        if (!active) return;
        setDetails(character);
        setSheetText(character.sheet === null ? '' : JSON.stringify(character.sheet, null, 2));
        setSessions(list);
        // A mudança costuma vir do fim de uma sessão: a mais recente já vem escolhida.
        setSessionId(list[0]?.id ?? '');
      },
      () => { if (active) setLoadError(true); },
    );
    return () => { active = false; };
  }, [apiUrl, accessToken, campaignId, characterId]);

  function onSheetText(text: string) {
    setSheetText(text);
    setValidation(null);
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

  async function submit(current: CharacterDetails) {
    const sheet = parseSheet(sheetText);
    if (sheet === null) {
      setValidation('invalid_json');
      return;
    }
    // Só vai a ficha que mudou; em branco não apaga a ficha guardada.
    const sheetChanged = sheet !== undefined && JSON.stringify(sheet) !== JSON.stringify(current.sheet);
    if (!sheetChanged && adding.length === 0 && removing.length === 0) {
      setStatus({ status: 'nothing' });
      return;
    }
    setStatus({ status: 'saving' });
    const result = await applyChange(apiUrl, accessToken, campaignId, characterId, {
      sessionId: sessionId === '' ? null : sessionId,
      reason: reason.trim(),
      ...(sheetChanged ? { sheet } : {}),
      addTechniques: toNewTechniques(adding),
      removeTechniqueIds: removing,
    }).catch((): ChangeFailure => ({ error: 'failed' }));
    if ('error' in result) {
      setStatus({ status: 'failed', failure: result });
      return;
    }
    onSaved();
  }

  function onSubmit(event: SubmitEvent) {
    event.preventDefault();
    if (details === null || reason.trim() === '' || status.status === 'saving') return;
    void submit(details);
  }

  if (loadError) return <p role="alert">Não foi possível carregar a ficha de {characterName}.</p>;
  if (details === null) return <p>Carregando a ficha…</p>;

  return (
    <form aria-label={`Mudar ficha de ${characterName}`} onSubmit={onSubmit}>
      <XlsxImport
        sheetText={sheetText}
        onImported={(text) => {
          onSheetText(text);
          void validate(text);
        }}
      />
      <label>
        Ficha (JSON)
        <textarea rows={12} spellCheck={false} value={sheetText} onChange={(e) => { onSheetText(e.target.value); }} />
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

      {details.techniques.length > 0 && (
        <fieldset>
          <legend>Técnicas atuais</legend>
          {details.techniques.map((t) => (
            <label key={t.id}>
              <input
                type="checkbox"
                checked={removing.includes(t.id)}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setRemoving((current) => (checked ? [...current, t.id] : current.filter((id) => id !== t.id)));
                }}
              />{' '}
              Tirar {techniqueLabel(t)}
            </label>
          ))}
        </fieldset>
      )}
      <TechniquePicker apiUrl={apiUrl} accessToken={accessToken} legend="Técnicas novas" picked={adding} onChange={setAdding} />

      <label>
        Sessão
        <select value={sessionId} onChange={(e) => { setSessionId(e.target.value); }}>
          <option value="">Sem sessão</option>
          {sessions.map((s) => (
            <option key={s.id} value={s.id}>
              Sessão {s.number}
            </option>
          ))}
        </select>
      </label>
      <label>
        Motivo
        <textarea rows={2} required maxLength={500} value={reason} onChange={(e) => { setReason(e.target.value); }} />
      </label>

      <button type="submit" disabled={status.status === 'saving'}>Salvar mudança</button>{' '}
      <button type="button" onClick={onCancel}>Cancelar</button>
      {status.status === 'nothing' && <p role="alert">Nada mudou. Edite a ficha ou escolha técnicas para tirar ou acrescentar.</p>}
      {status.status === 'failed' && (
        <div role="alert">
          <p>{changeFailureMessage(status.failure)}</p>
          {status.failure.error === 'invalid_sheet' && (
            <ul>
              {status.failure.problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          {status.failure.error === 'rules_broken' && (
            <ul>
              {status.failure.violations.map((v) => (
                <li key={v.message}>{v.message}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </form>
  );
}

function techniques(list: ChangedTechnique[]): string {
  return list.map(techniqueLabel).join('; ');
}

function ChangeItem({ change }: { change: CharacterChange }) {
  const date = new Date(change.changedAt).toLocaleDateString('pt-BR');
  const session = change.sessionNumber === null ? 'sem sessão' : `sessão ${String(change.sessionNumber)}`;
  const differences = change.sheetAfter === null ? [] : sheetDiff(change.sheetBefore, change.sheetAfter);
  return (
    <li>
      <p>
        {date} · {session} · {change.changedBy ?? 'Alguém'}: {change.reason}
      </p>
      {change.sheetAfter !== null && differences.length === 0 && <p>Ficha gravada de novo, sem diferenças.</p>}
      {differences.length > 0 && (
        <ul aria-label="Ficha alterada">
          {differences.map((d) => (
            <li key={d.path}>
              {d.path}: {show(d.before)} → {show(d.after)}
            </li>
          ))}
        </ul>
      )}
      {change.techniquesAdded.length > 0 && <p>Técnicas acrescentadas: {techniques(change.techniquesAdded)}</p>}
      {change.techniquesRemoved.length > 0 && <p>Técnicas tiradas: {techniques(change.techniquesRemoved)}</p>}
    </li>
  );
}

type HistoryProps = { apiUrl: string; accessToken: string; campaignId: string; characterId: string; characterName: string };

/** O histórico de mudanças de um personagem, da mais recente para a mais antiga. */
export function HistoryView({ apiUrl, accessToken, campaignId, characterId, characterName }: HistoryProps) {
  const [changes, setChanges] = useState<CharacterChange[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    fetchChanges(apiUrl, accessToken, campaignId, characterId).then(
      (list) => { if (active) setChanges(list); },
      () => { if (active) setError(true); },
    );
    return () => { active = false; };
  }, [apiUrl, accessToken, campaignId, characterId]);

  if (error) return <p role="alert">Não foi possível carregar o histórico de {characterName}.</p>;
  if (changes === null) return <p>Carregando o histórico…</p>;
  if (changes.length === 0) return <p className="empty">Nenhuma mudança registrada para {characterName}.</p>;
  return (
    <ul aria-label={`Histórico de ${characterName}`}>
      {changes.map((change) => (
        <ChangeItem key={change.id} change={change} />
      ))}
    </ul>
  );
}
