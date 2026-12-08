import { useEffect, useState } from 'react';

/**
 * Navegação por telas, com o "voltar" do celular funcionando, sem dependência: o endereço fica
 * depois do "#" (por exemplo, "#/campanhas"). Assim a Vercel não precisa reescrever caminhos para
 * o index.html, e os previews funcionam do mesmo jeito.
 */
export type Route = { page: 'campanhas' } | { page: 'livro' } | { page: 'not_found' };

/** Os endereços de cada tela, para os links. */
export const paths = { campanhas: '#/campanhas', livro: '#/livro' } as const;

/** A tela do endereço. Sem endereço, a tela inicial é a das campanhas. */
export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, '').replace(/\/+$/, '');
  if (path === '' || path === '/campanhas') return { page: 'campanhas' };
  if (path === '/livro') return { page: 'livro' };
  return { page: 'not_found' };
}

/** A tela atual, que muda quando o endereço muda (um link, o voltar do navegador). */
export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  useEffect(() => {
    const onChange = () => { setRoute(parseRoute(window.location.hash)); };
    window.addEventListener('hashchange', onChange);
    return () => { window.removeEventListener('hashchange', onChange); };
  }, []);
  return route;
}
