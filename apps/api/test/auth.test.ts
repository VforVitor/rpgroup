import { describe, expect, it, vi } from 'vitest';
import { cachedJwks } from '../src/auth.ts';

const KEYS = { keys: [{ kty: 'EC', kid: 'key-1' }] };
const ok = () => Promise.resolve(new Response(JSON.stringify(KEYS)));

describe('cachedJwks', () => {
  it('busca as chaves uma vez e reutiliza dentro do prazo', async () => {
    const fetchFn = vi.fn(ok);
    let time = 0;
    const keys = cachedJwks('http://x/jwks', { ttlMs: 1000, fetchFn, now: () => time });

    await keys();
    time = 999;
    await keys();
    expect(fetchFn).toHaveBeenCalledTimes(1);

    time = 1000;
    expect(await keys()).toEqual(KEYS.keys);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('falha quando o Supabase Auth responde com erro', async () => {
    const keys = cachedJwks('http://x/jwks', {
      fetchFn: () => Promise.resolve(new Response('', { status: 503 })),
    });
    await expect(keys()).rejects.toThrow('HTTP 503');
  });

  it('falha quando a resposta não tem chaves', async () => {
    const keys = cachedJwks('http://x/jwks', {
      fetchFn: () => Promise.resolve(new Response(JSON.stringify({ keys: [] }))),
    });
    await expect(keys()).rejects.toThrow('nenhuma chave');
  });
});
