import { describe, expect, it, vi } from 'vitest';
import { ApiError, fetchMe } from '../src/api.ts';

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
