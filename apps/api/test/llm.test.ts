import { describe, expect, it, vi } from 'vitest';
import { openAiCompatibleClient } from '../src/llm.ts';

const URL = 'https://api.cloudflare.com/client/v4/accounts/abc/ai/v1';
const MESSAGES = [
  { role: 'system' as const, content: 'Instruções' },
  { role: 'user' as const, content: 'Anotação' },
];

function client(fetchFn: typeof fetch, timeoutMs?: number) {
  return openAiCompatibleClient({ url: URL, apiKey: 'token', model: '@cf/openai/gpt-oss-120b', fetchFn, ...(timeoutMs ? { timeoutMs } : {}) });
}

const reply = (status: number, body: unknown) => vi.fn<typeof fetch>(() => Promise.resolve(new Response(JSON.stringify(body), { status })));

describe('openAiCompatibleClient', () => {
  it('envia o modelo, as mensagens, o token, temperatura zero e o limite de tokens', async () => {
    const fetchFn = reply(200, { choices: [{ message: { content: '{"ok":1}', reasoning_content: 'pensei' } }], usage: { prompt_tokens: 120, completion_tokens: 30 } });
    const result = await client(fetchFn).complete(MESSAGES);
    expect(result).toEqual({ ok: true, content: '{"ok":1}', usage: { promptTokens: 120, completionTokens: 30 } });
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(url).toBe(`${URL}/chat/completions`);
    expect(init?.method).toBe('POST');
    expect(init?.headers).toEqual({ Authorization: 'Bearer token', 'Content-Type': 'application/json' });
    expect(JSON.parse(init?.body as string)).toEqual({ model: '@cf/openai/gpt-oss-120b', messages: MESSAGES, temperature: 0, max_tokens: 4096 });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('sem o uso de tokens na resposta, devolve null', async () => {
    const result = await client(reply(200, { choices: [{ message: { content: 'x' } }] })).complete(MESSAGES);
    expect(result).toEqual({ ok: true, content: 'x', usage: { promptTokens: null, completionTokens: null } });
  });

  it.each([
    [429, 'rate_limited'],
    [500, 'unavailable'],
    [503, 'unavailable'],
    [400, 'failed'],
    [401, 'failed'],
  ])('status %i vira %s, sem repetir a chamada', async (status, error) => {
    const fetchFn = reply(status, { errors: [] });
    expect(await client(fetchFn).complete(MESSAGES)).toEqual({ ok: false, error });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('rede fora vira unavailable', async () => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.reject(new TypeError('fetch failed')));
    expect(await client(fetchFn).complete(MESSAGES)).toEqual({ ok: false, error: 'unavailable' });
  });

  it('tempo esgotado vira unavailable', async () => {
    const fetchFn = vi.fn<typeof fetch>((_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => { reject(new DOMException('timeout', 'TimeoutError')); });
    }));
    expect(await client(fetchFn, 10).complete(MESSAGES)).toEqual({ ok: false, error: 'unavailable' });
  });

  it.each([
    ['resposta que não é JSON', 'oops'],
    ['sem choices', JSON.stringify({ result: {} })],
    ['choices vazio', JSON.stringify({ choices: [] })],
    ['conteúdo nulo', JSON.stringify({ choices: [{ message: { content: null } }] })],
  ])('%s vira failed', async (_case, text) => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(new Response(text, { status: 200 })));
    expect(await client(fetchFn).complete(MESSAGES)).toEqual({ ok: false, error: 'failed' });
  });
});
