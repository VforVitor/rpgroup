/**
 * Content Security Policy da SPA (ADR-37, ADR-40).
 *
 * Vai numa tag <meta> injetada só no build, porque as origens do Supabase e da API
 * mudam por ambiente (preview, produção). `frame-ancestors` não funciona em <meta>
 * e fica no cabeçalho, em `vercel.json`.
 */
export type CspOrigins = { supabaseUrl: string; apiUrl: string };

export function buildCsp({ supabaseUrl, apiUrl }: CspOrigins): string {
  // Só a origem (esquema, host e porta): o navegador ignora caminhos em connect-src de forma inconsistente.
  const supabase = new URL(supabaseUrl).origin;
  const api = new URL(apiUrl).origin;
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src 'self' ${supabase} ${api}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join('; ');
}
