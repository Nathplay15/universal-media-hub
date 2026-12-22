import { useEffect, useState } from 'react';
import { whenSettled } from './backClose';

export interface Route {
  path: string;
  params: URLSearchParams;
  /** Segments du chemin, ex : /library/a/b → ['library','a','b'] */
  parts: string[];
}

function parse(): Route {
  const clean = window.location.hash.replace(/^#/, '') || '/';
  const q = clean.indexOf('?');
  const path = q >= 0 ? clean.slice(0, q) : clean;
  const params = new URLSearchParams(q >= 0 ? clean.slice(q + 1) : '');
  return { path, params, parts: path.split('/').filter(Boolean).map((p) => decodeURIComponent(p)) };
}

export function useRoute(): Route {
  const [route, setRoute] = useState(parse);
  useEffect(() => {
    const on = () => setRoute(parse());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

export function navigate(to: string, replace = false): void {
  const h = to.startsWith('#') ? to : `#${to}`;
  whenSettled(() => {
    if (replace) window.location.replace(h);
    else window.location.hash = h;
  });
}

/** Appelé par Android quand Retour n'a plus d'historique : revient à l'accueil s'il n'y est pas déjà */
(globalThis as { umhRootBack?: () => boolean }).umhRootBack = () => {
  const h = window.location.hash;
  if (!h || h === '#' || h === '#/') return false;
  navigate('/', true);
  return true;
};

export function back(fallback = '/'): void {
  if (window.history.length > 1) window.history.back();
  else navigate(fallback, true);
}

export const routes = {
  home: () => '/',
  item: (ref: string) => `/item?ref=${encodeURIComponent(ref)}`,
  person: (name: string, origin?: { provider: string; id?: string; image?: string }) =>
    `/person?name=${encodeURIComponent(name)}${origin ? `&src=${encodeURIComponent(origin.provider)}${origin.id ? `&id=${encodeURIComponent(origin.id)}` : ''}${origin.image ? `&img=${encodeURIComponent(origin.image)}` : ''}` : ''}`,
  browse: (ref: string) => `/browse?ref=${encodeURIComponent(ref)}`,
  library: (provider: string, id: string) => `/library/${encodeURIComponent(provider)}/${encodeURIComponent(id)}`,
  play: (ref: string, extra = '') => `/play?ref=${encodeURIComponent(ref)}${extra}`,
  remote: (sourceId: string, ref?: string) => `/remote?source=${encodeURIComponent(sourceId)}${ref ? `&ref=${encodeURIComponent(ref)}` : ''}`,
  search: (q?: string) => `/search${q ? `?q=${encodeURIComponent(q)}` : ''}`,
  game: (ref: string) => `/game?ref=${encodeURIComponent(ref)}`,
  read: (ref: string) => `/read?ref=${encodeURIComponent(ref)}`,
  settings: (section?: string) => `/settings${section ? `/${section}` : ''}`,
};
