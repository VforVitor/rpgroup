import { describe, expect, it } from 'vitest';
import { FOREIGN_ORIGIN, parseConfig, runSmoke, type SmokeConfig, type SmokeDeps } from './smoke.ts';

const COMMIT = 'a'.repeat(40);
const OLD = 'b'.repeat(40);
const API = 'https://api.test';
const WEB = 'https://web.test';
const CSP = `default-src &#39;self&#39;; connect-src &#39;self&#39; https://x.supabase.co ${API}; object-src &#39;none&#39;`;

const NO_HEADERS: Record<string, string> = {};

const config: SmokeConfig = { apiUrl: API, allowedOrigin: WEB, expectedCommit: COMMIT, webUrl: `${WEB}/`, timeoutMs: 30_000, intervalMs: 10_000 };

type Server = {
  apiCommit: string[];
  meStatus: number;
  corsFor: (origin: string) => Record<string, string>;
  webCommit: string[];
  html: (commit: string) => string;
  webHeaders: Record<string, string>;
};

function healthyServer(): Server {
  return {
    apiCommit: [COMMIT],
    meStatus: 401,
    corsFor: (origin) => (origin === WEB ? { 'access-control-allow-origin': WEB } : NO_HEADERS),
    webCommit: [COMMIT],
    html: (commit) =>
      `<head><meta http-equiv="Content-Security-Policy" content="${CSP}"><meta name="rpgroup-commit" content="${commit}"></head>`,
    webHeaders: { 'content-security-policy': "frame-ancestors 'none'", 'x-content-type-options': 'nosniff' },
  };
}

/** Simula a API e o frontend; cada leitura de commit consome o próximo da lista (o último se repete). */
function fakeDeps(server: Server) {
  let clock = 0;
  const logs: string[] = [];
  const next = (list: string[]) => (list.length > 1 ? list.shift() : list[0]) ?? '';
  const deps: SmokeDeps = {
    now: () => clock,
    sleep: (ms) => {
      clock += ms;
      return Promise.resolve();
    },
    log: (message) => logs.push(message),
    fetch: (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const headers = new Headers(init?.headers);
      if (init?.method === 'OPTIONS') {
        return Promise.resolve(new Response(null, { status: 204, headers: server.corsFor(headers.get('Origin') ?? '') }));
      }
      if (url === `${API}/health`) return Promise.resolve(Response.json({ status: 'ok', commit: next(server.apiCommit) }));
      if (url === `${API}/me`) return Promise.resolve(Response.json({ error: 'unauthorized' }, { status: server.meStatus }));
      if (url === `${WEB}/`) {
        return Promise.resolve(new Response(server.html(next(server.webCommit)), { headers: server.webHeaders }));
      }
      return Promise.resolve(new Response(null, { status: 404 }));
    },
  };
  return { deps, logs };
}

describe('runSmoke', () => {
  it('passa quando a API e o frontend estão no commit esperado e protegidos', async () => {
    const { deps } = fakeDeps(healthyServer());
    expect(await runSmoke(config, deps)).toEqual([]);
  });

  it('espera a versão nova entrar no ar antes de conferir', async () => {
    const server = { ...healthyServer(), apiCommit: [OLD, OLD, COMMIT], webCommit: [OLD, COMMIT] };
    const { deps, logs } = fakeDeps(server);
    expect(await runSmoke(config, deps)).toEqual([]);
    expect(logs.filter((l) => l.includes(OLD))).toHaveLength(3);
  });

  it('falha quando a versão nova não entra no ar dentro do prazo', async () => {
    const { deps } = fakeDeps({ ...healthyServer(), apiCommit: [OLD] });
    expect(await runSmoke(config, deps)).toEqual([`API: commit publicado ainda é ${OLD}`]);
  });

  it('trata falha de rede como "ainda não", sem mostrar detalhes', async () => {
    const { deps } = fakeDeps(healthyServer());
    const realFetch = deps.fetch;
    let calls = 0;
    deps.fetch = (input, init) => (calls++ === 0 ? Promise.reject(new TypeError('fetch failed')) : realFetch(input, init));
    expect(await runSmoke(config, deps)).toEqual([]);
  });

  it('falha quando /me responde sem exigir token', async () => {
    const { deps } = fakeDeps({ ...healthyServer(), meStatus: 200 });
    expect(await runSmoke(config, deps)).toEqual(['/me sem token respondeu 200, esperado 401']);
  });

  it('falha quando o CORS libera uma origem estranha', async () => {
    const { deps } = fakeDeps({ ...healthyServer(), corsFor: () => ({ 'access-control-allow-origin': '*' }) });
    expect(await runSmoke(config, deps)).toEqual([`CORS não liberou ${WEB}`, 'CORS liberou uma origem estranha (*)']);
  });

  it('falha quando o CORS não libera o frontend ou libera credenciais', async () => {
    const server = healthyServer();
    server.corsFor = (origin) =>
      origin === WEB ? { 'access-control-allow-origin': WEB, 'access-control-allow-credentials': 'true' } : NO_HEADERS;
    expect(await runSmoke(config, fakeDeps(server).deps)).toEqual(['CORS não deveria liberar credenciais']);

    server.corsFor = () => ({});
    expect(await runSmoke(config, fakeDeps(server).deps)).toEqual([`CORS não liberou ${WEB}`]);
  });

  it('confere a origem estranha de verdade', async () => {
    const seen: string[] = [];
    const server = healthyServer();
    server.corsFor = (origin) => {
      seen.push(origin);
      return origin === WEB ? { 'access-control-allow-origin': WEB } : NO_HEADERS;
    };
    await runSmoke(config, fakeDeps(server).deps);
    expect(seen).toEqual([WEB, FOREIGN_ORIGIN]);
  });

  it('falha quando o frontend não tem CSP, não libera a API ou usa unsafe-inline', async () => {
    const noCsp = { ...healthyServer(), html: (c: string) => `<meta name="rpgroup-commit" content="${c}">` };
    expect(await runSmoke(config, fakeDeps(noCsp).deps)).toEqual(['index.html sem a CSP']);

    const otherApi = { ...healthyServer(), html: (c: string) => healthyServer().html(c).replace(API, 'https://outra.test') };
    expect(await runSmoke(config, fakeDeps(otherApi).deps)).toEqual([`CSP não libera a API (${API}) em connect-src`]);

    const inline = { ...healthyServer(), html: (c: string) => healthyServer().html(c).replace('object-src', "script-src &#39;unsafe-inline&#39;; object-src") };
    expect(await runSmoke(config, fakeDeps(inline).deps)).toEqual(['CSP com unsafe-inline ou unsafe-eval']);
  });

  it('falha quando faltam os cabeçalhos de segurança do frontend', async () => {
    const { deps } = fakeDeps({ ...healthyServer(), webHeaders: {} });
    expect(await runSmoke(config, deps)).toEqual([
      "cabeçalho CSP sem frame-ancestors 'none'",
      'cabeçalho X-Content-Type-Options ausente',
    ]);
  });

  it('pula o frontend quando não há URL dele', async () => {
    const { deps } = fakeDeps({ ...healthyServer(), webCommit: [OLD] });
    expect(await runSmoke({ ...config, webUrl: undefined }, deps)).toEqual([]);
  });
});

describe('parseConfig', () => {
  const env = { SMOKE_API_URL: `${API}/`, SMOKE_ALLOWED_ORIGIN: `${WEB}/`, SMOKE_EXPECTED_COMMIT: COMMIT };

  it('lê a configuração e normaliza as URLs', () => {
    expect(parseConfig(env)).toEqual({ apiUrl: API, allowedOrigin: WEB, expectedCommit: COMMIT, webUrl: undefined, timeoutMs: 600_000, intervalMs: 10_000 });
  });

  it.each([
    ['variável ausente', { ...env, SMOKE_API_URL: undefined }, /SMOKE_API_URL/],
    ['commit abreviado', { ...env, SMOKE_EXPECTED_COMMIT: 'abc1234' }, /SHA completo/],
    ['prazo inválido', { ...env, SMOKE_TIMEOUT_SECONDS: '-1' }, /TIMEOUT/],
  ])('recusa %s', (_case, input, error) => {
    expect(() => parseConfig(input)).toThrow(error);
  });
});
