import { Logo } from './Logo';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { navigate } from '../lib/router';
import { Icon } from './icons';
import { haptic } from '../lib/theme';
import { tr } from '../i18n';
import { isKids, openPicker } from '../lib/profiles';

const ALL_TABS = [
  { path: '/', label: tr("Accueil"), icon: 'home', active: 'home-fill', match: (p: string) => p === '/' },
  { path: '/libraries', label: tr("Explorer"), icon: 'library', active: 'library-fill', match: (p: string) => p.startsWith('/librar') || p.startsWith('/browse') || p.startsWith('/live') },
  { path: '/search', label: tr("Rechercher"), icon: 'search', active: 'search', match: (p: string) => p.startsWith('/search') },
  { path: '/mylist', label: tr("Ma liste"), icon: 'bookmark', active: 'bookmark-fill', match: (p: string) => p.startsWith('/mylist') },
  { path: '/settings', label: tr("Réglages"), icon: 'settings', active: 'settings', match: (p: string) => p.startsWith('/settings') },
];

/** Profil enfant : pas de réglages, un bouton pour changer de profil à la place */
const TABS = isKids
  ? [...ALL_TABS.filter((t) => t.path !== '/settings'), { path: '#profiles', label: tr("Profils"), icon: 'users', active: 'users', match: () => false }]
  : ALL_TABS;

function go(path: string, current: string) {
  haptic();
  if (path === '#profiles') return openPicker();
  if (current === path) document.querySelector('.main')?.scrollTo({ top: 0, behavior: 'smooth' });
  else navigate(path);
}

export function Layout({ path, children, hasMini, pane }: { path: string; children: ReactNode; hasMini: boolean; pane?: ReactNode }) {
  useEffect(() => {
    document.documentElement.style.setProperty('--mini-h', hasMini ? '72px' : '0px');
  }, [hasMini]);
  return (
    <div className="app">
      <nav className="rail" aria-label={tr("Navigation principale")}>
        <button className="brand-badge" onClick={() => go('/', path)} aria-label="MediaHub">
          <Logo size={38} />
        </button>
        {TABS.map((t) => (
          <button key={t.path} className={`rail-item ${t.match(path) ? 'active' : ''}`} onClick={() => go(t.path, path)}>
            <Icon name={t.match(path) ? t.active : t.icon} size={23} />
            {t.label}
          </button>
        ))}
        <div className="grow" />
      </nav>
      <main className="main" id="main">
        <div className="content">{children}</div>
      </main>
      {pane ? <aside className="pane" aria-label={tr("Fiche")}><div className="content">{pane}</div></aside> : null}
      <nav className="tabbar" aria-label={tr("Onglets")}>
        {TABS.map((t) => (
          <button key={t.path} className={`tab ${t.match(path) ? 'active' : ''}`} onClick={() => go(t.path, path)}>
            <span className="tab-ico">
              <Icon name={t.match(path) ? t.active : t.icon} size={22} />
            </span>
            {t.label}
          </button>
        ))}
      </nav>
    </div>
  );
}

/** Barre supérieure : transparente en haut de page, floutée au défilement. */
export function TopBar({ title, back, right, overlay, brand }: { title?: ReactNode; back?: boolean; right?: ReactNode; overlay?: boolean; brand?: boolean }) {
  const [solid, setSolid] = useState(false);
  // Grand titre de page encore visible : le petit titre de la barre attend qu'il passe dessous
  const [bigTitle, setBigTitle] = useState(false);
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    // La barre suit la colonne où elle se trouve (page, ou fiche à droite sur tablette)
    const main = bar.current?.closest<HTMLElement>('.main, .pane') ?? null;
    if (!main) return;
    const on = () => {
      setSolid(main.scrollTop > (overlay ? 220 : 8));
      const big = main.querySelector<HTMLElement>('.page-title');
      setBigTitle(!!big && big.getBoundingClientRect().bottom > (bar.current?.getBoundingClientRect().bottom ?? 64));
    };
    on();
    // Le contenu de la page peut arriver un peu après la barre
    const late = window.setTimeout(on, 350);
    main.addEventListener('scroll', on, { passive: true });
    return () => {
      window.clearTimeout(late);
      main.removeEventListener('scroll', on);
    };
  }, [overlay]);
  return (
    <header ref={bar} className={`topbar ${solid ? 'solid' : ''} ${overlay ? 'overlay' : ''}`}>
      {back && (
        <button className={`icon-btn ${overlay && !solid ? 'glass' : ''}`} onClick={() => (window.history.length > 1 ? window.history.back() : navigate('/'))} aria-label={tr("Retour")}>
          <Icon name="arrow-left" />
        </button>
      )}
      {brand && (
        <div className="brand">
          <Logo size={32} />
          MediaHub
        </div>
      )}
      {title !== undefined ? <div className="title" style={{ opacity: (overlay && !solid) || bigTitle ? 0 : 1, transition: 'opacity .25s' }}>{title}</div> : <div className="spacer" />}
      {right}
    </header>
  );
}
