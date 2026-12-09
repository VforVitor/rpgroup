// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GrantedPointsFields, XlsxImport } from '../src/systems/naruto-sns-sheet-tools.tsx';
import { template } from './naruto-sns-xlsx-template.ts';
import { buildXlsx } from './xlsx-fixture.ts';

afterEach(() => {
  cleanup();
});

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const file = (data: ArrayBuffer | string, name = 'ficha.xlsx') => new File([data], name, { type: XLSX });

function choose(input: HTMLElement, chosen: File) {
  fireEvent.change(input, { target: { files: [chosen] } });
}

describe('XlsxImport', () => {
  function renderImport(sheetText = '') {
    const onImported = vi.fn<(text: string) => void>();
    render(<XlsxImport sheetText={sheetText} onImported={onImported} />);
    return { onImported, input: screen.getByLabelText('Importar ficha do Excel (.xlsx)') };
  }

  it('importa a planilha da mesa e mostra o que não veio dela', async () => {
    const { onImported, input } = renderImport();
    // Num navegador, o campo de arquivo é limpo para a mesma planilha poder ser importada de novo.
    const cleared = vi.fn<(value: string) => void>();
    Object.defineProperty(input, 'value', { configurable: true, get: () => '', set: cleared });
    choose(input, file(buildXlsx(template())));
    await vi.waitFor(() => { expect(onImported).toHaveBeenCalledTimes(1); });
    expect(cleared).toHaveBeenCalledWith('');
    const sheet = JSON.parse(onImported.mock.calls[0]?.[0] ?? '{}') as Record<string, unknown>;
    expect(sheet).toMatchObject({ campaignLevel: 5, aptitudes: ['Acuidade', 'Maestria', 'Especialista', 'Diligente'] });
    expect(sheet).not.toHaveProperty('grantedPoints');
    const notes = within(screen.getByRole('list', { name: 'Avisos da importação' })).getAllByRole('listitem').map((li) => li.textContent);
    expect(notes[0]).toBe('Poderes e técnicas não vêm da planilha: escolha as técnicas na busca do livro.');
    expect(notes.some((n) => n.includes('Talento Natural'))).toBe(true);
  });

  it('mantém os pontos concedidos que já estavam na ficha, e avisa', async () => {
    const granted = { attributes: 2, skills: 0, powers: 1, reason: 'Sessões 1 e 2' };
    const { onImported, input } = renderImport(JSON.stringify({ campaignLevel: 4, grantedPoints: granted }));
    choose(input, file(buildXlsx(template())));
    await vi.waitFor(() => { expect(onImported).toHaveBeenCalledTimes(1); });
    expect(JSON.parse(onImported.mock.calls[0]?.[0] ?? '{}')).toMatchObject({ campaignLevel: 5, grantedPoints: granted });
    expect(screen.getByText('Os pontos concedidos pelo mestre que já estavam na ficha foram mantidos.')).toBeTruthy();
  });

  it.each([
    ['uma planilha de outro formato', () => file(buildXlsx(template({ D13: 'POTÊNCIA' }))), 'Esta planilha não é o modelo de ficha da mesa'],
    ['um arquivo que não é planilha', () => file('não sou uma planilha', 'ficha.txt'), 'O arquivo não é uma planilha .xlsx.'],
    ['um arquivo grande demais', () => file('x'.repeat(5 * 1024 * 1024 + 1)), 'O arquivo é grande demais para uma ficha.'],
  ])('recusa %s com uma mensagem, sem mexer na ficha', async (_case, chosen, message) => {
    const { onImported, input } = renderImport();
    choose(input, chosen());
    expect((await screen.findByRole('alert')).textContent).toContain(message);
    expect(onImported).not.toHaveBeenCalled();
    expect(screen.queryByRole('list', { name: 'Avisos da importação' })).toBeNull();
  });

  it('só aceita .xlsx no seletor de arquivo', () => {
    const { input } = renderImport();
    expect(input.getAttribute('accept')).toBe(`.xlsx,${XLSX}`);
  });
});

describe('GrantedPointsFields', () => {
  /** O campo com o texto da ficha num estado, como nos formulários. */
  function Harness({ initial }: { initial: string }) {
    const [text, setText] = useState(initial);
    return (
      <>
        <GrantedPointsFields sheetText={text} onSheetText={setText} />
        <output aria-label="ficha">{text}</output>
      </>
    );
  }
  const sheetNow = () => JSON.parse(screen.getByLabelText('ficha').textContent) as Record<string, unknown>;

  it('sem ficha, ou com a ficha fora do JSON, explica e não mostra os campos', () => {
    render(<Harness initial="" />);
    expect(screen.getByText('Importe ou preencha a ficha para informar os pontos concedidos.')).toBeTruthy();
    expect(screen.queryByLabelText('De atributo')).toBeNull();
    cleanup();
    render(<Harness initial="{ quebrado" />);
    expect(screen.queryByLabelText('De atributo')).toBeNull();
  });

  it('mostra os pontos que estão na ficha', () => {
    render(<Harness initial={JSON.stringify({ campaignLevel: 4, grantedPoints: { attributes: 2, skills: 1, powers: 3, reason: 'Sessão 1' } })} />);
    expect(screen.getByLabelText<HTMLInputElement>('De atributo').value).toBe('2');
    expect(screen.getByLabelText<HTMLInputElement>('De perícia').value).toBe('1');
    expect(screen.getByLabelText<HTMLInputElement>('De poder').value).toBe('3');
    expect(screen.getByLabelText<HTMLInputElement>('Motivo dos pontos').value).toBe('Sessão 1');
  });

  it('escreve os pontos e o motivo na ficha, mantendo o resto', () => {
    render(<Harness initial={JSON.stringify({ campaignLevel: 4, attributes: { vigor: 1 } })} />);
    fireEvent.change(screen.getByLabelText('De atributo'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('De poder'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('Motivo dos pontos'), { target: { value: 'Sessões 1 e 2' } });
    expect(sheetNow()).toEqual({
      campaignLevel: 4,
      attributes: { vigor: 1 },
      grantedPoints: { attributes: 2, skills: 0, powers: 1, reason: 'Sessões 1 e 2' },
    });
  });

  it('valores fora do intervalo ficam entre 0 e 99; em branco vale 0', () => {
    render(<Harness initial={JSON.stringify({ campaignLevel: 4 })} />);
    fireEvent.change(screen.getByLabelText('De atributo'), { target: { value: '150' } });
    fireEvent.change(screen.getByLabelText('De perícia'), { target: { value: '-3' } });
    fireEvent.change(screen.getByLabelText('Motivo dos pontos'), { target: { value: 'x' } });
    expect(sheetNow()).toMatchObject({ grantedPoints: { attributes: 99, skills: 0 } });
    fireEvent.change(screen.getByLabelText('De atributo'), { target: { value: '' } });
    expect(sheetNow()).toMatchObject({ grantedPoints: { attributes: 0 } });
  });

  it('sem pontos nem motivo, o campo sai da ficha', () => {
    render(<Harness initial={JSON.stringify({ campaignLevel: 4, grantedPoints: { attributes: 1, skills: 0, powers: 0, reason: '' } })} />);
    fireEvent.change(screen.getByLabelText('De atributo'), { target: { value: '0' } });
    expect(sheetNow()).toEqual({ campaignLevel: 4 });
  });
});
