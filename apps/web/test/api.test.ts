import { describe, expect, it, vi } from 'vitest';
import { ApiError, fetchMe, searchRules } from '../src/api.ts';

const ME = { id: 'a0000000-0000-4000-8000-000000000001', displayName: 'Ana' };

function fakeFetch(status: number, body: unknown) {
  return vi.fn<typeof fetch>(() => Promise.resolve(new Response(JSON.stringify(body), { status })));
}

describe('fetchMe', () => {
  it('envia o JWT do usuário e devolve o perfil', async () => {
    const fetchFn = fakeFetch(200, ME);

    await expect(fetchMe('http://api.test', 'token-123', fetchFn)).resolves.toEqual(ME);
    expect(fetchFn).toHaveBeenCalledWith('http://api.test/me', {
      headers: { Authorization: 'Bearer token-123' },
    });
  });

  it('lança ApiError com o status quando a API recusa', async () => {
    const promise = fetchMe('http://api.test', 'token', fakeFetch(401, { error: 'unauthorized' }));
    await expect(promise).rejects.toBeInstanceOf(ApiError);
    await expect(fetchMe('http://api.test', 'token', fakeFetch(401, {}))).rejects.toMatchObject({ status: 401 });
  });

  it('rejeita uma resposta fora do formato esperado', async () => {
    await expect(fetchMe('http://api.test', 'token', fakeFetch(200, { id: 'x' }))).rejects.toThrow();
  });
});

const CANHAO = {
  id: 'e0000000-0000-4000-8000-000000000002',
  kind: 'effect',
  name: 'Canhão',
  source: 'Livro Básico, p. 95',
  sourcePath: 'Poderes > Ninpou (Arte Ninja) > Canhão',
  data: { level: 1 },
  body: 'Texto inventado.',
};

describe('searchRules', () => {
  it('envia o JWT e a consulta escapada, e devolve os resultados', async () => {
    const fetchFn = fakeFetch(200, { results: [CANHAO] });

    await expect(searchRules('http://api.test', 'token-123', 'canhão & raio?', fetchFn)).resolves.toEqual([CANHAO]);
    expect(fetchFn).toHaveBeenCalledWith('http://api.test/rules/search?q=canh%C3%A3o%20%26%20raio%3F', {
      headers: { Authorization: 'Bearer token-123' },
    });
  });

  it('lança ApiError com o status quando a API recusa', async () => {
    await expect(searchRules('http://api.test', 'token', 'x', fakeFetch(400, { error: 'invalid_query' }))).rejects.toMatchObject({
      status: 400,
    });
  });

  it('rejeita uma resposta fora do formato esperado', async () => {
    await expect(searchRules('http://api.test', 'token', 'x', fakeFetch(200, { results: [{ name: 'x' }] }))).rejects.toThrow();
    await expect(searchRules('http://api.test', 'token', 'x', fakeFetch(200, [CANHAO]))).rejects.toThrow();
  });
});
