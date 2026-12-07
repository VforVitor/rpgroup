import type { SheetReport } from './api.ts';
import { sheetSummary } from './systems/naruto-sns.ts';

/** O texto da ficha como JSON; undefined quando está em branco, e null quando não é JSON. */
export function parseSheet(text: string): unknown {
  if (text.trim() === '') return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/** O relatório da validação: valores calculados, divergências e regras quebradas. */
export function ReportView({ report }: { report: SheetReport }) {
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
