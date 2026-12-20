import { useEffect, useState, type ReactNode } from 'react';
import { navigate } from '../lib/router';
import { Icon } from './icons';
import { haptic } from '../lib/theme';
import { tr } from '../i18n';

const TABS = [
  { path: '/', label: tr("Accueil"), icon: 'home', active: 'home-fill', match: (p: string) => p === '/' },
  { path: '/libraries', label: tr("Explorer"), icon: 'library', active: 'library-fill', match: (p: string) => p.startsWith('/librar') || p.startsWith('/browse') || p.startsWith('/live') },
  { path: '/search', label: tr("Rechercher"), icon: 'search', active: 'search', match: (p: string) => p.startsWith('/search') },
  { path: '/mylist', label: tr("Ma liste"), icon: 'bookmark', active: 'bookmark-fill', match: (p: string) => p.startsWith('/mylist') },
  { path: '/settings', label: tr("Réglages"), icon: 'settings', active: 'settings', match: (p: string) => p.startsWith('/settings') },
];

function go(path: string, current: string) {
  haptic();
  if (current === path) document.querySelector('.main')?.scrollTo({ top: 0, behavior: 'smooth' });
  else navigate(path);
}

export function Layout({ path, children, hasMini }: { path: string; children: ReactNode; hasMini: boolean }) {
  useEffect(() => {
    document.documentElement.style.setProperty('--mini-h', hasMini ? '72px' : '0px');
  }, [hasMini]);
  return (
    <div className="app">
      <nav className="rail" aria-label={tr("Navigation principale")}>
        <button className="brand-badge" onClick={() => go('/', path)} aria-label="MediaHub">
          <Icon name="play" size={17} />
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
  useEffect(() => {
    const main = document.getElementById('main');
    if (!main) return;
    const on = () => setSolid(main.scrollTop > (overlay ? 220 : 8));
    on();
    main.addEventListener('scroll', on, { passive: true });
    return () => main.removeEventListener('scroll', on);
  }, [overlay]);
  return (
    <header className={`topbar ${solid ? 'solid' : ''} ${overlay ? 'overlay' : ''}`}>
      {back && (
        <button className={`icon-btn ${overlay && !solid ? 'glass' : ''}`} onClick={() => (window.history.length > 1 ? window.history.back() : navigate('/'))} aria-label={tr("Retour")}>
          <Icon name="arrow-left" />
        </button>
      )}
      {brand && (
        <div className="brand">
          <span className="brand-badge"><Icon name="play" size={16} /></span>
          MediaHub
        </div>
      )}
      {title !== undefined ? <div className="title" style={{ opacity: overlay && !solid ? 0 : 1, transition: 'opacity .25s' }}>{title}</div> : <div className="spacer" />}
      {right}
    </header>
  );
}
