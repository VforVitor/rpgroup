import { useState, type ChangeEvent } from 'react';
import { readXlsx, XlsxError } from '../xlsx.ts';
import { sheetFromXlsx } from './naruto-sns-xlsx.ts';

/**
 * Ferramentas da ficha do Naruto Shinobi no Sho para quem não quer escrever JSON (ADR-31,
 * atualização de dezembro de 2026): importar a planilha Excel da mesa e informar os pontos
 * concedidos pelo mestre. As duas trabalham sobre o texto da ficha, que continua sendo a fonte:
 * quem prefere pode editar o JSON direto.
 */

/** Uma ficha de personagem é pequena; acima disso, o arquivo não é uma ficha. */
const MAX_FILE_BYTES = 5 * 1024 * 1024;

type Sheet = Record<string, unknown>;

/** O texto da ficha como objeto, ou null se estiver em branco ou não for um objeto JSON. */
function parseObject(text: string): Sheet | null {
  if (text.trim() === '') return null;
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Sheet) : null;
  } catch {
    return null;
  }
}

const format = (sheet: Sheet) => JSON.stringify(sheet, null, 2);

type ImportProps = {
  /** O texto atual da ficha: os pontos concedidos que já estão nele são mantidos. */
  sheetText: string;
  /** A ficha importada, como texto, para o formulário validar. */
  onImported: (text: string) => void;
};

/** Importa a ficha da planilha Excel da mesa. O arquivo é lido no navegador e não sai do aparelho. */
export function XlsxImport({ sheetText, onImported }: ImportProps) {
  const [notes, setNotes] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function read(file: File) {
    if (file.size > MAX_FILE_BYTES) {
      setError('O arquivo é grande demais para uma ficha.');
      return;
    }
    setBusy(true);
    try {
      const result = await sheetFromXlsx(await readXlsx(await file.arrayBuffer()));
      if (!result.ok) {
        setError(result.message);
        return;
      }
      // Os pontos concedidos não estão na planilha: os que já estavam na ficha continuam.
      const granted = parseObject(sheetText)?.grantedPoints;
      const kept = granted === undefined ? [] : ['Os pontos concedidos pelo mestre que já estavam na ficha foram mantidos.'];
      setNotes([...result.notes, ...kept]);
      onImported(format(granted === undefined ? result.sheet : { ...result.sheet, grantedPoints: granted }));
    } catch (e) {
      setError(e instanceof XlsxError ? e.message : 'Não foi possível ler a planilha.');
    } finally {
      setBusy(false);
    }
  }

  function onChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Limpa o campo para a mesma planilha poder ser importada de novo depois de corrigida.
    event.target.value = '';
    setError(null);
    setNotes([]);
    if (file) void read(file);
  }

  return (
    <div>
      <label>
        Importar ficha do Excel (.xlsx)
        <input
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          disabled={busy}
          onChange={onChange}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      {notes.length > 0 && (
        <ul aria-label="Avisos da importação">
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

type GrantedProps = { sheetText: string; onSheetText: (text: string) => void };

type Granted = { attributes: number; skills: number; powers: number; reason: string };

function grantedOf(sheet: Sheet): Granted {
  const raw = (typeof sheet.grantedPoints === 'object' && sheet.grantedPoints !== null ? sheet.grantedPoints : {}) as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) ? v : 0);
  return { attributes: num(raw.attributes), skills: num(raw.skills), powers: num(raw.powers), reason: typeof raw.reason === 'string' ? raw.reason : '' };
}

/**
 * Os pontos que o mestre concedeu além da Tabela de Evolução, com o motivo. Escreve direto no
 * texto da ficha; sem pontos nem motivo, o campo sai da ficha.
 */
export function GrantedPointsFields({ sheetText, onSheetText }: GrantedProps) {
  const sheet = parseObject(sheetText);
  if (sheet === null) {
    return (
      <fieldset>
        <legend>Pontos concedidos pelo mestre</legend>
        <p className="muted">Importe ou preencha a ficha para informar os pontos concedidos.</p>
      </fieldset>
    );
  }
  const current = sheet;
  const granted = grantedOf(current);

  function update(change: Partial<Granted>) {
    const next = { ...granted, ...change };
    const rest = Object.fromEntries(Object.entries(current).filter(([key]) => key !== 'grantedPoints'));
    const empty = next.attributes === 0 && next.skills === 0 && next.powers === 0 && next.reason.trim() === '';
    onSheetText(format(empty ? rest : { ...rest, grantedPoints: next }));
  }

  const points = (field: 'attributes' | 'skills' | 'powers', label: string) => (
    <label>
      {label}
      <input
        type="number"
        inputMode="numeric"
        min={0}
        max={99}
        value={String(granted[field])}
        onChange={(e) => {
          const value = Number.parseInt(e.target.value, 10);
          update({ [field]: Number.isNaN(value) ? 0 : Math.min(Math.max(value, 0), 99) });
        }}
      />
    </label>
  );

  return (
    <fieldset>
      <legend>Pontos concedidos pelo mestre</legend>
      <p className="muted">Pontos dados no fim das sessões, além da Tabela de Evolução. Sem eles, a validação acusa pontos demais.</p>
      {points('attributes', 'De atributo')}
      {points('skills', 'De perícia')}
      {points('powers', 'De poder')}
      <label>
        Motivo dos pontos
        <input
          type="text"
          maxLength={500}
          value={granted.reason}
          placeholder="Por exemplo: sessões 1 a 3"
          onChange={(e) => { update({ reason: e.target.value }); }}
        />
      </label>
    </fieldset>
  );
}
