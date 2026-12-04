import { serve } from '@hono/node-server';
import { parseEnv } from './env.ts';
import { createAppFromEnv } from './from-env.ts';

const env = parseEnv(process.env);
const app = createAppFromEnv(env);

serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.log(JSON.stringify({ level: 'info', message: 'api listening', port: info.port, env: env.DEPLOY_ENV }));
});
