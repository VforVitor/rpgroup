import { defineConfig, loadEnv, type HtmlTagDescriptor, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { buildCsp } from './csp.ts';

// Injeta a CSP só no build. No `vite dev`, o React Refresh usa script inline e quebraria.
function contentSecurityPolicy(mode: string): Plugin {
  return {
    name: 'rpgroup-csp',
    apply: 'build',
    transformIndexHtml() {
      const env = loadEnv(mode, process.cwd(), 'VITE_');
      if (!env.VITE_SUPABASE_URL || !env.VITE_API_URL) {
        throw new Error('VITE_SUPABASE_URL e VITE_API_URL são obrigatórias no build (CSP).');
      }
      const content = buildCsp({ supabaseUrl: env.VITE_SUPABASE_URL, apiUrl: env.VITE_API_URL });
      const tags: HtmlTagDescriptor[] = [
        { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content }, injectTo: 'head-prepend' },
      ];
      // Commit do build, que a Vercel informa. O smoke test espera por ele depois do deploy.
      const commit = process.env.VERCEL_GIT_COMMIT_SHA;
      if (commit && /^[0-9a-f]{40}$/.test(commit)) {
        tags.push({ tag: 'meta', attrs: { name: 'rpgroup-commit', content: commit }, injectTo: 'head' });
      }
      return tags;
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), contentSecurityPolicy(mode)],
  server: { port: 5173, strictPort: true },
}));
