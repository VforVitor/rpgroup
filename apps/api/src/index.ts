import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { cachedJwks } from './auth.ts';
import { parseEnv } from './env.ts';
import { supabaseGetOwnProfile } from './profiles.ts';

const env = parseEnv(process.env);
const authUrl = `${env.SUPABASE_URL}/auth/v1`;

const app = createApp({
  keys: cachedJwks(`${authUrl}/.well-known/jwks.json`),
  issuer: authUrl,
  getOwnProfile: supabaseGetOwnProfile(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY),
  webOrigin: env.WEB_ORIGIN,
});

serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.log(JSON.stringify({ level: 'info', message: 'api listening', port: info.port }));
});
