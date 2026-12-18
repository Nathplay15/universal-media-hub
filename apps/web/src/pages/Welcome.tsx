import { navigate, routes } from '../lib/router';
import { SOURCE_TYPES } from '../lib/sourceTypes';
import { Icon } from '../ui/icons';

export function Welcome() {
  return (
    <div className="welcome">
      <div className="welcome-bg" />
      <div className="welcome-mosaic" aria-hidden>
        {Array.from({ length: 18 }, (_, i) => (
          <div key={i} style={{ animationDelay: `${(i % 6) * 0.4}s` }} />
        ))}
      </div>
      <div className="page-enter">
        <span className="brand-badge" style={{ width: 54, height: 54, borderRadius: 18, marginBottom: 22 }}>
          <Icon name="play" size={26} />
        </span>
        <h1>
          Tous tes médias.
          <br />
          <em>Une seule app.</em>
        </h1>
        <p>
          MediaHub se connecte directement à tes serveurs et partages — Jellyfin, Plex, Kodi, NAS, IPTV, podcasts… — sans aucun serveur intermédiaire.
          Tout reste sur ton téléphone.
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
            <Icon name="plus" size={20} /> Ajouter ma première source
          </button>
          <button className="btn btn-soft" style={{ height: 54 }} onClick={() => navigate(routes.settings('add') + '?type=jellyfin')}>
            Connexion Jellyfin
          </button>
        </div>
      </div>
    </div>
  );
}
