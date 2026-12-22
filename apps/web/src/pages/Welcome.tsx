import { useEffect } from 'react';
import { markSetup } from '../ui/SetupGuide';
import { Logo } from '../ui/Logo';
import { navigate, routes } from '../lib/router';
import { SOURCE_TYPES } from '../lib/sourceTypes';
import { Icon } from '../ui/icons';
import { tr } from '../i18n';

export function Welcome() {
  useEffect(markSetup, []);
  return (
    <div className="welcome">
      <div className="welcome-bg" />
      <div className="welcome-mosaic" aria-hidden>
        {Array.from({ length: 18 }, (_, i) => (
          <div key={i} style={{ animationDelay: `${(i % 6) * 0.4}s` }} />
        ))}
      </div>
      <div className="page-enter">
        <div className="welcome-logo"><Logo size={64} /></div>
        <h1>
          {tr("Tous tes médias.")}
          <br />
          <em>{tr("Une seule app.")}</em>
        </h1>
        <p>
          {tr("MediaHub se connecte directement à tes serveurs et partages — Jellyfin, Plex, Kodi, NAS, IPTV, podcasts… — sans aucun serveur intermédiaire. Tout reste sur ton téléphone.")}
        </p>
        <div className="logos">
          {SOURCE_TYPES.slice(0, 9).map((t) => (
            <span key={t.type} className="chip" style={{ height: 30 }}>
              <span style={{ width: 10, height: 10, borderRadius: 3, background: t.color }} />
              {t.label}
            </span>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button className="btn btn-accent" style={{ height: 54, padding: '0 26px', fontSize: '1.02rem' }} onClick={() => navigate(routes.settings('add'))}>
            <Icon name="plus" size={20} /> {tr("Ajouter ma première source")}
          </button>
          {document.documentElement.classList.contains('tv') && (
            <button className="btn btn-soft" style={{ height: 54, padding: '0 22px', fontSize: '1.02rem' }} onClick={() => navigate(routes.settings('pair'))}>
              <Icon name="phone" size={20} /> {tr("Configurer avec mon téléphone")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
