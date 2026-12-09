import { useEffect, useState } from 'react';

/**
 * Navegação por telas, com o "voltar" do celular funcionando, sem dependência: o endereço fica
 * depois do "#" (por exemplo, "#/campanhas"). Assim a Vercel não precisa reescrever caminhos para
 * o index.html, e os previews funcionam do mesmo jeito.
 */

/** As abas da página de uma campanha, na ordem em que aparecem. */
export const CAMPAIGN_TABS = ['sessoes', 'personagens', 'decisoes', 'convites'] as const;
export type CampaignTab = (typeof CAMPAIGN_TABS)[number];

/** As abas da página de uma sessão. */
export const SESSION_TABS = ['registro', 'anotacoes'] as const;
export type SessionTab = (typeof SESSION_TABS)[number];

export type Route =
  | { page: 'campanhas' }
  | { page: 'campanha'; campaignId: string; tab: CampaignTab }
  | { page: 'sessao'; campaignId: string; sessionId: string; tab: SessionTab }
  | { page: 'livro' }
  | { page: 'ajuda'; section: string | null }
  | { page: 'not_found' };

/** Os endereços de cada tela, para os links. */
export const paths = {
  campanhas: '#/campanhas',
  livro: '#/livro',
  /** A página Ajuda, com o guia da mesa; com uma seção, abre nela. */
  ajuda: (section?: string) => (section === undefined ? '#/ajuda' : `#/ajuda/${section}`),
  campanha: (campaignId: string, tab: CampaignTab = 'sessoes') =>
    tab === 'sessoes' ? `#/campanhas/${campaignId}` : `#/campanhas/${campaignId}/${tab}`,
  sessao: (campaignId: string, sessionId: string, tab: SessionTab = 'registro') =>
    tab === 'registro' ? `#/campanhas/${campaignId}/sessoes/${sessionId}` : `#/campanhas/${campaignId}/sessoes/${sessionId}/${tab}`,
} as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const isTab = (value: string): value is CampaignTab => (CAMPAIGN_TABS as readonly string[]).includes(value);
const isSessionTab = (value: string): value is SessionTab => (SESSION_TABS as readonly string[]).includes(value);

/** A tela do endereço. Sem endereço, a tela inicial é a das campanhas. */
export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, '').replace(/\/+$/, '');
  if (path === '' || path === '/campanhas') return { page: 'campanhas' };
  if (path === '/livro') return { page: 'livro' };
  if (path === '/ajuda') return { page: 'ajuda', section: null };
  const help = /^\/ajuda\/([a-z0-9-]{1,80})$/.exec(path);
  if (help?.[1] !== undefined) return { page: 'ajuda', section: help[1] };
  const [, first, campaignId, tab, sessionId, sessionTab, ...rest] = path.split('/');
  if (first !== 'campanhas' || campaignId === undefined || !UUID.test(campaignId) || rest.length > 0) return { page: 'not_found' };
  if (tab === undefined) return { page: 'campanha', campaignId, tab: 'sessoes' };
  if (sessionId === undefined) return isTab(tab) ? { page: 'campanha', campaignId, tab } : { page: 'not_found' };
  // A página de uma sessão fica dentro da aba Sessões: #/campanhas/<id>/sessoes/<sessão>.
  if (tab === 'sessoes' && UUID.test(sessionId)) {
    if (sessionTab === undefined) return { page: 'sessao', campaignId, sessionId, tab: 'registro' };
    if (isSessionTab(sessionTab)) return { page: 'sessao', campaignId, sessionId, tab: sessionTab };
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
