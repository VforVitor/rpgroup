/**
 * Smoke test depois de um deploy (Fase 1, ADR-45).
 *
 * 1. Espera a API publicar o commit esperado (o Render leva minutos e o plano gratuito dorme).
 * 2. Confere a API: /health ok, /me sem token devolve 401, CORS libera só a origem certa.
 * 3. Se houver URL do frontend: espera o commit esperado e confere a CSP e os cabeçalhos de segurança.
 *
 * Uso (variáveis de ambiente):
 *   SMOKE_API_URL          URL pública da API
 *   SMOKE_ALLOWED_ORIGIN   origem que o CORS da API deve liberar (WEB_ORIGIN do ambiente)
 *   SMOKE_EXPECTED_COMMIT  SHA completo do commit publicado
 *   SMOKE_WEB_URL          opcional: URL pública do frontend
 *   SMOKE_TIMEOUT_SECONDS  opcional: quanto esperar pela versão nova (padrão 600)
 *
 *   node scripts/smoke.ts
 */

export type SmokeConfig = {
  apiUrl: string;
  allowedOrigin: string;
  expectedCommit: string;
  webUrl?: string;
  timeoutMs: number;
  intervalMs: number;
};

export type SmokeDeps = {
  fetch: typeof fetch;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  log: (message: string) => void;
};

/** Origem que nunca pode ser liberada pelo CORS. */
export const FOREIGN_ORIGIN = 'https://smoke-test.invalid';
const REQUEST_TIMEOUT_MS = 15_000;
const SHA = /^[0-9a-f]{40}$/;

export function parseConfig(env: Record<string, string | undefined>): SmokeConfig {
  const missing = ['SMOKE_API_URL', 'SMOKE_ALLOWED_ORIGIN', 'SMOKE_EXPECTED_COMMIT'].filter((name) => !env[name]);
  if (missing.length > 0) throw new Error(`Variáveis ausentes: ${missing.join(', ')}`);
  const expectedCommit = env.SMOKE_EXPECTED_COMMIT ?? '';
  if (!SHA.test(expectedCommit)) throw new Error('SMOKE_EXPECTED_COMMIT precisa ser um SHA completo.');
  const timeoutSeconds = Number(env.SMOKE_TIMEOUT_SECONDS ?? '600');
  if (!Number.isFinite(timeoutSeconds) || timeoutSeconds <= 0) throw new Error('SMOKE_TIMEOUT_SECONDS inválido.');
  return {
    apiUrl: new URL(env.SMOKE_API_URL ?? '').href.replace(/\/+$/, ''),
    allowedOrigin: new URL(env.SMOKE_ALLOWED_ORIGIN ?? '').origin,
    expectedCommit,
    webUrl: env.SMOKE_WEB_URL ? new URL(env.SMOKE_WEB_URL).href : undefined,
    timeoutMs: timeoutSeconds * 1000,
    intervalMs: 10_000,
  };
}

/** Repete `probe` até devolver null (sucesso) ou o prazo acabar; devolve o último problema. */
async function waitFor(what: string, probe: () => Promise<string | null>, config: SmokeConfig, deps: SmokeDeps) {
  const deadline = deps.now() + config.timeoutMs;
  for (;;) {
    let problem: string | null;
    try {
      problem = await probe();
    } catch (error) {
      problem = `falha de rede (${(error as Error).name})`;
    }
    if (problem === null) return null;
    if (deps.now() >= deadline) return `${what}: ${problem}`;
    deps.log(`${what}: ${problem}; tentando de novo.`);
    await deps.sleep(config.intervalMs);
  }
}

function get(deps: SmokeDeps, url: string, headers: Record<string, string> = {}) {
  return deps.fetch(url, { headers, redirect: 'manual', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
}

export async function checkApi(config: SmokeConfig, deps: SmokeDeps): Promise<string[]> {
  const versionProblem = await waitFor(
    'API',
    async () => {
      const res = await get(deps, `${config.apiUrl}/health`);
      if (res.status !== 200) return `/health respondeu ${String(res.status)}`;
      const body = (await res.json()) as { status?: unknown; commit?: unknown };
      if (body.status !== 'ok') return '/health sem status ok';
      if (body.commit !== config.expectedCommit) return `commit publicado ainda é ${String(body.commit)}`;
      return null;
    },
    config,
    deps,
  );
  if (versionProblem) return [versionProblem];

  const failures: string[] = [];

  const me = await get(deps, `${config.apiUrl}/me`);
  if (me.status !== 401) failures.push(`/me sem token respondeu ${String(me.status)}, esperado 401`);

  const preflight = (origin: string) =>
    deps.fetch(`${config.apiUrl}/me`, {
      method: 'OPTIONS',
      headers: { Origin: origin, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

  const allowed = await preflight(config.allowedOrigin);
  if (allowed.headers.get('access-control-allow-origin') !== config.allowedOrigin) {
    failures.push(`CORS não liberou ${config.allowedOrigin}`);
  }
  if (allowed.headers.get('access-control-allow-credentials') !== null) {
    failures.push('CORS não deveria liberar credenciais');
  }

  const foreign = await preflight(FOREIGN_ORIGIN);
  const foreignAllowed = foreign.headers.get('access-control-allow-origin');
  if (foreignAllowed !== null) failures.push(`CORS liberou uma origem estranha (${foreignAllowed})`);

  return failures;
}

export async function checkWeb(config: SmokeConfig, deps: SmokeDeps, webUrl: string): Promise<string[]> {
  let html = '';
  let headers = new Headers();
  const versionProblem = await waitFor(
    'Frontend',
    async () => {
      const res = await get(deps, webUrl);
      if (res.status !== 200) return `respondeu ${String(res.status)}`;
      html = await res.text();
      headers = res.headers;
      const commit = /<meta name="rpgroup-commit" content="([0-9a-f]{40})"/.exec(html)?.[1];
      if (commit !== config.expectedCommit) return `commit publicado ainda é ${commit ?? 'desconhecido'}`;
      return null;
    },
    config,
    deps,
  );
  if (versionProblem) return [versionProblem];

  const failures: string[] = [];
  const csp = /<meta http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1]?.replaceAll('&#39;', "'");
  if (!csp) {
    failures.push('index.html sem a CSP');
  } else {
    const connect = csp.split(';').map((d) => d.trim()).find((d) => d.startsWith('connect-src '));
    const apiOrigin = new URL(config.apiUrl).origin;
    if (!connect?.split(' ').includes(apiOrigin)) failures.push(`CSP não libera a API (${apiOrigin}) em connect-src`);
    if (/unsafe-inline|unsafe-eval/.test(csp)) failures.push('CSP com unsafe-inline ou unsafe-eval');
  }
  if (!headers.get('content-security-policy')?.includes("frame-ancestors 'none'")) {
    failures.push("cabeçalho CSP sem frame-ancestors 'none'");
  }
  if (headers.get('x-content-type-options') !== 'nosniff') failures.push('cabeçalho X-Content-Type-Options ausente');
  return failures;
}

export async function runSmoke(config: SmokeConfig, deps: SmokeDeps): Promise<string[]> {
  const failures = await checkApi(config, deps);
  if (config.webUrl) failures.push(...(await checkWeb(config, deps, config.webUrl)));
  return failures;
}

if (import.meta.main) {
  const config = parseConfig(process.env);
  const failures = await runSmoke(config, {
    fetch,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: Date.now,
    log: (message) => {
      console.log(message);
    },
  });
  if (failures.length > 0) {
    console.error('Smoke test falhou:');
    for (const failure of failures) console.error(`- ${failure}`);
    process.exit(1);
  }
  console.log(`Smoke test ok: commit ${config.expectedCommit} no ar.`);
}
