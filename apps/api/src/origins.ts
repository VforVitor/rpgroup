/**
 * Decide quais origens de navegador podem chamar a API (CORS).
 *
 * Sempre: a origem exata do frontend (`webOrigin`).
 * Só no staging: os previews da Vercel deste projeto, no formato
 * `https://<projeto>-<hash de 9 caracteres>-<escopo>.vercel.app` (ADR-41, ADR-45).
 * O hash não tem hífen e é sorteado pela Vercel, então outra conta não consegue
 * montar um endereço que case com o padrão escolhendo nome de projeto ou de escopo.
 */
export type PreviewOrigins = {
  /** Nome do projeto na Vercel. Só letras minúsculas, números e hífen. */
  project: string;
  /** Slug do escopo (conta ou time) dono do projeto na Vercel. */
  scope: string;
};

export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function createOriginMatcher(webOrigin: string, preview?: PreviewOrigins): (origin: string) => boolean {
  let previewPattern: RegExp | undefined;
  if (preview) {
    if (!SLUG.test(preview.project) || !SLUG.test(preview.scope)) {
      throw new Error('Projeto e escopo da Vercel precisam ser slugs (a-z, 0-9 e hífen).');
    }
    // Slugs validados acima não têm metacaracteres de regex (o hífen fora de [] é literal).
    previewPattern = new RegExp(`^https://${preview.project}-[a-z0-9]{9}-${preview.scope}\\.vercel\\.app$`);
  }
  return (origin) => origin === webOrigin || (previewPattern?.test(origin) ?? false);
}
