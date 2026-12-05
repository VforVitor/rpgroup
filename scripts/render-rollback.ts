/**
 * Rollback automático da API em produção (ADR-45), pela API do Render.
 *
 * Antes do deploy, `live` anota o deploy que está no ar. Se o smoke test da versão
 * nova falhar, `rollback` volta o serviço para aquele deploy. O workflow então roda
 * o smoke test de novo, esperando o commit anterior.
 *
 * Uso (variáveis de ambiente RENDER_API_KEY e RENDER_SERVICE_ID):
 *   node scripts/render-rollback.ts live              imprime "deploy_id=..." e "commit=..."
 *   node scripts/render-rollback.ts rollback <id>     volta para o deploy <id>
 */

export const RENDER_API = 'https://api.render.com/v1';
const SERVICE_ID = /^srv-[a-z0-9]+$/;
const DEPLOY_ID = /^dep-[a-z0-9]+$/;
const SHA = /^[0-9a-f]{40}$/;
const REQUEST_TIMEOUT_MS = 30_000;

export type RenderConfig = { apiKey: string; serviceId: string };
export type LiveDeploy = { deployId: string; commit: string };

export function parseConfig(env: Record<string, string | undefined>): RenderConfig {
  const apiKey = env.RENDER_API_KEY ?? '';
  const serviceId = env.RENDER_SERVICE_ID ?? '';
  if (!apiKey) throw new Error('RENDER_API_KEY ausente.');
  if (!SERVICE_ID.test(serviceId)) throw new Error('RENDER_SERVICE_ID ausente ou inválido.');
  return { apiKey, serviceId };
}

function request(config: RenderConfig, doFetch: typeof fetch, path: string, init: RequestInit = {}) {
  return doFetch(`${RENDER_API}/services/${config.serviceId}${path}`, {
    ...init,
    headers: { accept: 'application/json', authorization: `Bearer ${config.apiKey}`, 'content-type': 'application/json' },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
}

type DeployItem = { deploy?: { id?: unknown; status?: unknown; commit?: { id?: unknown } } };

/** O deploy no ar agora, ou null se não houver (primeiro deploy do serviço). */
export async function findLiveDeploy(config: RenderConfig, doFetch: typeof fetch): Promise<LiveDeploy | null> {
  const response = await request(config, doFetch, '/deploys?limit=20');
  if (!response.ok) throw new Error(`Render respondeu ${String(response.status)} ao listar os deploys.`);
  const items = (await response.json()) as DeployItem[];
  const live = items.map((item) => item.deploy).find((deploy) => deploy?.status === 'live');
  if (!live) return null;
  const deployId = live.id;
  const commit = live.commit?.id;
  if (typeof deployId !== 'string' || !DEPLOY_ID.test(deployId)) throw new Error('Deploy no ar com id inesperado.');
  if (typeof commit !== 'string' || !SHA.test(commit)) throw new Error('Deploy no ar sem commit.');
  return { deployId, commit };
}

export async function rollback(config: RenderConfig, doFetch: typeof fetch, deployId: string): Promise<void> {
  if (!DEPLOY_ID.test(deployId)) throw new Error('Id de deploy inválido.');
  const response = await request(config, doFetch, '/rollback', { method: 'POST', body: JSON.stringify({ deployId }) });
  if (!response.ok) throw new Error(`Render respondeu ${String(response.status)} ao pedir o rollback.`);
}

if (import.meta.main) {
  const [command, deployId] = process.argv.slice(2);
  const config = parseConfig(process.env);
  if (command === 'live') {
    const live = await findLiveDeploy(config, fetch);
    // Formato do GITHUB_OUTPUT. Vazio quando não há deploy anterior para onde voltar.
    console.log(`deploy_id=${live?.deployId ?? ''}`);
    console.log(`commit=${live?.commit ?? ''}`);
  } else if (command === 'rollback' && deployId) {
    await rollback(config, fetch, deployId);
    console.error(`Rollback pedido para ${deployId}.`);
  } else {
    console.error('Uso: render-rollback.ts live | rollback <deploy-id>');
    process.exit(2);
  }
}
