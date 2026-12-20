import { openExternal, serviceSearchUrl } from '../lib/external';
import { toast } from './toast';
import { tr } from '../i18n';

/** Logos des plateformes (Netflix, Prime Video…) : un geste ouvre le titre dans l'appli du service */
export function ProviderList({ label, list, title }: { label: string; list: { name: string; logo?: string }[]; title: string }) {
  return (
    <div className="seerr-providers">
      <span className="lbl">{label}</span>
      <div className="logos">
        {list.slice(0, 10).map((p) => (
          <button
            key={p.name}
            className="prov"
            title={p.name}
            aria-label={tr("Ouvrir dans {0}", [p.name])}
            onClick={() => {
              const url = serviceSearchUrl(p.name, title);
              if (url) openExternal(url);
              else toast(tr("Disponible sur {0}", [p.name]), 'info');
            }}
          >
            {p.logo ? <img src={p.logo} alt={p.name} loading="lazy" /> : <span>{p.name}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}
