import { describe, expect, it } from 'vitest';
import { RENDER_API, findLiveDeploy, parseConfig, rollback, type RenderConfig } from './render-rollback.ts';

const config: RenderConfig = { apiKey: 'chave-secreta', serviceId: 'srv-abc123' };
const COMMIT = 'c'.repeat(40);

type Call = { url: string; init: RequestInit };

function fakeFetch(status: number, body: unknown) {
  const calls: Call[] = [];
  const doFetch = ((url: string, init: RequestInit) => {
    calls.push({ url, init });
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  }) as unknown as typeof fetch;
  return { doFetch, calls };
}

function deploy(id: string, status: string, commit: string | null = COMMIT) {
  return { deploy: { id, status, commit: commit === null ? undefined : { id: commit } }, cursor: id };
}

describe('parseConfig', () => {
  it('exige a chave e um id de serviço válido', () => {
    expect(parseConfig({ RENDER_API_KEY: 'k', RENDER_SERVICE_ID: 'srv-abc123' })).toEqual({ apiKey: 'k', serviceId: 'srv-abc123' });
    expect(() => parseConfig({ RENDER_SERVICE_ID: 'srv-abc123' })).toThrow('RENDER_API_KEY');
    expect(() => parseConfig({ RENDER_API_KEY: 'k' })).toThrow('RENDER_SERVICE_ID');
    expect(() => parseConfig({ RENDER_API_KEY: 'k', RENDER_SERVICE_ID: 'srv-abc/../x' })).toThrow('RENDER_SERVICE_ID');
  });
});

describe('findLiveDeploy', () => {
  it('devolve o deploy no ar, ignorando os outros', async () => {
    const { doFetch, calls } = fakeFetch(200, [
      deploy('dep-new', 'build_in_progress'),
      deploy('dep-live', 'live'),
      deploy('dep-old', 'deactivated'),
    ]);
    expect(await findLiveDeploy(config, doFetch)).toEqual({ deployId: 'dep-live', commit: COMMIT });
    expect(calls[0]?.url).toBe(`${RENDER_API}/services/srv-abc123/deploys?limit=20`);
    expect(new Headers(calls[0]?.init.headers).get('authorization')).toBe('Bearer chave-secreta');
  });

  it('devolve null quando nenhum deploy está no ar', async () => {
    const { doFetch } = fakeFetch(200, [deploy('dep-a', 'build_failed')]);
    expect(await findLiveDeploy(config, doFetch)).toBeNull();
  });

  it('falha com status de erro, sem mostrar a chave', async () => {
    const { doFetch } = fakeFetch(401, { message: 'unauthorized' });
    const error = await findLiveDeploy(config, doFetch).catch((e: unknown) => e as Error);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain('401');
    expect((error as Error).message).not.toContain('chave-secreta');
  });

  it('recusa um deploy no ar sem commit ou com id inesperado', async () => {
    await expect(findLiveDeploy(config, fakeFetch(200, [deploy('dep-a', 'live', null)]).doFetch)).rejects.toThrow('commit');
    await expect(findLiveDeploy(config, fakeFetch(200, [deploy('x; rm', 'live')]).doFetch)).rejects.toThrow('id');
  });
});

describe('rollback', () => {
  it('pede o rollback para o deploy indicado', async () => {
    const { doFetch, calls } = fakeFetch(201, {});
    await rollback(config, doFetch, 'dep-live');
    expect(calls[0]?.url).toBe(`${RENDER_API}/services/srv-abc123/rollback`);
    expect(calls[0]?.init.method).toBe('POST');
    expect(JSON.parse(calls[0]?.init.body as string)).toEqual({ deployId: 'dep-live' });
  });

  it('falha quando o Render recusa', async () => {
    await expect(rollback(config, fakeFetch(404, {}).doFetch, 'dep-live')).rejects.toThrow('404');
  });

  it('recusa um id de deploy inválido sem chamar o Render', async () => {
    const { doFetch, calls } = fakeFetch(201, {});
    await expect(rollback(config, doFetch, '')).rejects.toThrow('inválido');
    expect(calls).toHaveLength(0);
  });
});
