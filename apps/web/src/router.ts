import { useEffect, useState } from 'react';

/**
 * Navegação por telas, com o "voltar" do celular funcionando, sem dependência: o endereço fica
 * depois do "#" (por exemplo, "#/campanhas"). Assim a Vercel não precisa reescrever caminhos para
 * o index.html, e os previews funcionam do mesmo jeito.
 */

/** As abas da página de uma campanha, na ordem em que aparecem. */
export const CAMPAIGN_TABS = ['sessoes', 'personagens', 'decisoes', 'convites'] as const;
export type CampaignTab = (typeof CAMPAIGN_TABS)[number];

export type Route =
  | { page: 'campanhas' }
  | { page: 'campanha'; campaignId: string; tab: CampaignTab }
  | { page: 'livro' }
  | { page: 'not_found' };

/** Os endereços de cada tela, para os links. */
export const paths = {
  campanhas: '#/campanhas',
  livro: '#/livro',
  campanha: (campaignId: string, tab: CampaignTab = 'sessoes') =>
    tab === 'sessoes' ? `#/campanhas/${campaignId}` : `#/campanhas/${campaignId}/${tab}`,
} as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const isTab = (value: string): value is CampaignTab => (CAMPAIGN_TABS as readonly string[]).includes(value);

/** A tela do endereço. Sem endereço, a tela inicial é a das campanhas. */
export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, '').replace(/\/+$/, '');
  if (path === '' || path === '/campanhas') return { page: 'campanhas' };
  if (path === '/livro') return { page: 'livro' };
  const [, first, campaignId, tab, ...rest] = path.split('/');
  if (first === 'campanhas' && campaignId !== undefined && UUID.test(campaignId) && rest.length === 0) {
    if (tab === undefined) return { page: 'campanha', campaignId, tab: 'sessoes' };
    if (isTab(tab)) return { page: 'campanha', campaignId, tab };
  }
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
