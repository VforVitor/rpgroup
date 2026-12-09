// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RuleSearch } from '../src/RuleSearch.tsx';
import type { RuleEntry } from '../src/api.ts';

const API_URL = 'http://api.test';
const TOKEN = 'token-da-ana';

// Entradas inventadas, no formato da API.
const LAMINA: RuleEntry = {
  id: 'e0000000-0000-4000-8000-000000000001',
  kind: 'effect',
  name: 'Lâmina de Teste',
  source: 'Livro Básico, p. 109',
  sourcePath: 'Poderes > Raiton > Efeitos de Nível 2 > Lâmina de Teste',
  data: { level: 2, prerequisite: 'Espírito 8', action: 'Movimento', duration: 'Sustentada', chakraCost: { fixed: 0 } },
  body: 'Primeira linha do texto.\nSegunda linha do texto.',
  techniques: [],
  rulings: [],
};
const ACUIDADE: RuleEntry = {
  id: 'e0000000-0000-4000-8000-000000000002',
  kind: 'aptitude',
  name: 'Acuidade de Teste',
  source: 'Livro Básico, p. 61',
  sourcePath: 'Aptidões > Acuidade de Teste',
  data: { category: 'tecnica', meta: true },
  body: 'Texto da aptidão.',
  techniques: [],
  rulings: [],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function stubFetch(status: number, body: unknown) {
  const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(new Response(JSON.stringify(body), { status })));
  vi.stubGlobal('fetch', fetchFn);
  return fetchFn;
}

function search(text: string) {
  fireEvent.change(screen.getByLabelText('Buscar no livro'), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'Buscar' }));
}

describe('RuleSearch', () => {
  it('busca ao enviar, com o JWT do usuário e a consulta sem espaços nas pontas', async () => {
    const fetchFn = stubFetch(200, { results: [LAMINA] });
    render(<RuleSearch apiUrl={API_URL} accessToken={TOKEN} />);

    fireEvent.change(screen.getByLabelText('Buscar no livro'), { target: { value: '  lâmina ' } });
    expect(fetchFn).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Buscar' }));

    await screen.findByText('Lâmina de Teste');
    expect(fetchFn).toHaveBeenCalledOnce();
    expect(fetchFn).toHaveBeenCalledWith(`${API_URL}/rules/search?q=l%C3%A2mina`, {
      headers: { Authorization: `Bearer ${TOKEN}` },
    });
  });

  it('mostra nome, tipo, página, campos em português e o texto com as quebras de linha', async () => {
    stubFetch(200, { results: [LAMINA, ACUIDADE] });
    render(<RuleSearch apiUrl={API_URL} accessToken={TOKEN} />);
    search('teste');

    const [first, second] = await screen.findAllByRole('listitem');
    if (!first || !second) throw new Error('faltam resultados');
    const firstDetails = first.querySelector('details');
    expect(firstDetails?.open).toBe(true);
    expect(second.querySelector('details')?.open).toBe(false);

    expect(within(first).getByText(/Efeito · Livro Básico, p\. 109/)).toBeTruthy();
    const terms = within(first).getAllByRole('term').map((t) => t.textContent);
    const values = within(first).getAllByRole('definition').map((d) => d.textContent);
    expect(terms).toEqual(['Nível', 'Pré-requisito', 'Ação', 'Duração', 'Custo de Chakra']);
    expect(values).toEqual(['2', 'Espírito 8', 'Movimento', 'Sustentada', '0']);
    expect(first.querySelectorAll('br')).toHaveLength(1);
    expect(first.textContent).toContain('Primeira linha do texto.');
    expect(first.textContent).toContain('Segunda linha do texto.');

    expect(within(second).getByText(/Aptidão · Livro Básico, p\. 61/)).toBeTruthy();
    expect(within(second).getAllByRole('definition').map((d) => d.textContent)).toEqual(['Técnica', 'Sim']);
  });

  it('mostra as técnicas de personagens que bateram com a consulta (ADR-30)', async () => {
    stubFetch(200, {
      results: [
        { ...LAMINA, techniques: [{ customName: 'Kaminari Dama', character: 'Kenji' }, { customName: 'Kaminari Veloz', character: 'Hana' }] },
        ACUIDADE,
      ],
    });
    render(<RuleSearch apiUrl={API_URL} accessToken={TOKEN} />);
    search('kaminari');

    const [first, second] = await screen.findAllByRole('listitem');
    if (!first || !second) throw new Error('faltam resultados');
    expect(within(first).getByText(/^Técnica de personagem:/).textContent).toBe(
      'Técnica de personagem: Kaminari Dama (Kenji), Kaminari Veloz (Hana)',
    );
    expect(within(second).queryByText(/Técnica de personagem/)).toBeNull();
  });

  it('mostra a decisão do mestre em destaque, com a campanha, antes do texto do livro (ADR-35)', async () => {
    stubFetch(200, {
      results: [
        { ...LAMINA, rulings: [
          { campaign: 'Campanha A', question: 'Atravessa armadura?', ruling: 'Sim, ignora 2.' },
          { campaign: 'Campanha B', question: 'Custa menos?', ruling: 'Não.' },
        ] },
        ACUIDADE,
      ],
    });
    render(<RuleSearch apiUrl={API_URL} accessToken={TOKEN} />);
    search('lamina');

    const [first, second] = await screen.findAllByRole('listitem');
    if (!first || !second) throw new Error('faltam resultados');
    expect(within(first).getByText(/Lâmina de Teste/).closest('summary')?.textContent).toContain('com decisão do mestre');
    const rulings = within(first).getByRole('region', { name: 'Decisões do mestre' });
    expect(rulings.textContent).toBe(
      'Decisão do mestre em Campanha A (vale sobre o texto do livro nessa campanha)Atravessa armadura?Sim, ignora 2.' +
        'Decisão do mestre em Campanha B (vale sobre o texto do livro nessa campanha)Custa menos?Não.',
    );
    const book = within(first).getByText('Texto do livro:');
    expect(rulings.compareDocumentPosition(book) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(second).queryByRole('region', { name: 'Decisões do mestre' })).toBeNull();
    expect(within(second).queryByText('Texto do livro:')).toBeNull();
    expect(second.textContent).not.toContain('com decisão do mestre');
  });

  it('não busca com a consulta vazia', () => {
    const fetchFn = stubFetch(200, { results: [] });
    render(<RuleSearch apiUrl={API_URL} accessToken={TOKEN} />);
    search('   ');
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('avisa quando nada é encontrado, com a consulta como texto', async () => {
    stubFetch(200, { results: [] });
    render(<RuleSearch apiUrl={API_URL} accessToken={TOKEN} />);
    search('zzz');
    expect((await screen.findByText('Nada encontrado para “zzz”.')).getAttribute('role')).toBe('status');
  });

  it('mostra um erro genérico quando a API falha ou responde fora do formato', async () => {
    stubFetch(500, { error: 'internal_error' });
    render(<RuleSearch apiUrl={API_URL} accessToken={TOKEN} />);
    search('raio');
    expect((await screen.findByRole('alert')).textContent).toBe('Não foi possível buscar agora. Tente de novo.');

    stubFetch(200, { results: [{ name: 'sem os outros campos' }] });
    search('raio');
    expect((await screen.findByRole('alert')).textContent).toBe('Não foi possível buscar agora. Tente de novo.');
  });

  it('não envia outra busca enquanto a anterior não termina', async () => {
    let resolve: (r: Response) => void = () => undefined;
    const fetchFn = vi.fn<typeof fetch>(() => new Promise((r) => { resolve = r; }));
    vi.stubGlobal('fetch', fetchFn);
    render(<RuleSearch apiUrl={API_URL} accessToken={TOKEN} />);

    search('raio');
    expect(await screen.findByText('Buscando…')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Buscar' }).disabled).toBe(true);
    fireEvent.submit(screen.getByRole('search'));
    expect(fetchFn).toHaveBeenCalledOnce();

    resolve(new Response(JSON.stringify({ results: [] }), { status: 200 }));
    await screen.findByText('Nada encontrado para “raio”.');
  });

  it('mostra o conteúdo do livro só como texto: nada vira HTML nem carrega recurso externo', async () => {
    const hostile = '<img src="https://evil.test/x.png" onerror="alert(1)"><script>alert(2)</script>';
    stubFetch(200, {
      results: [{ ...LAMINA, name: hostile, body: `${hostile}\n<a href="https://evil.test">link</a>`, data: { action: hostile }, techniques: [{ customName: hostile, character: hostile }] }],
    });
    const { container } = render(<RuleSearch apiUrl={API_URL} accessToken={TOKEN} />);
    search('lâmina');

    await screen.findAllByText(hostile, { exact: false });
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
    // Só os links do próprio app (a dica leva à Ajuda); nada do conteúdo vira link.
    expect([...container.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['#/ajuda/buscar-no-livro']);
    expect(container.textContent).toContain('<img src="https://evil.test/x.png"');
  });
});
