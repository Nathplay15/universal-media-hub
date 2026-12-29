import { Component, type ReactNode } from 'react';
import { noteError } from '../lib/diag';
import { isKids, pkey } from '../lib/profiles';
import { tr } from '../i18n';
import { Empty } from './Empty';

/** Mises de côté (pas effacées) par « Repartir sans mes données locales » ; comptes, serveurs et réglages restent */
const LOCAL = ['umh_history', 'umh_watched', 'umh_favorites', 'umh_recent_searches', 'umh_show_prefs', 'umh_moments', 'umh_bookmarks', 'umh_ratings', 'umh_notes', 'umh_highlights', 'umh_heard', 'umh_lib_prefs', 'umh_home_tv', 'umh_home_tv_grid'];

function setAside(): void {
  if (!confirm(tr("L'historique, Ma liste et les notes de ce profil gardés sur cet appareil seront mis de côté. Tes serveurs et réglages restent. Continuer ?"))) return;
  for (const k of LOCAL.map(pkey)) {
    const v = localStorage.getItem(k);
    if (v === null) continue;
    localStorage.removeItem(k);
    try {
      localStorage.setItem(`${k}.old`, v);
    } catch {
      /* plus de place : la copie est abandonnée */
    }
  }
  location.reload();
}

/** Un écran qui plante laisse la place à un message : le reste de l'app marche encore */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error): void {
    noteError(`écran : ${error.message}`);
  }
  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <div className="page crash" role="alert">
        <Empty icon="alert" title={tr("Cet écran a rencontré un problème")} text={this.state.error.message}>
          <button className="btn btn-accent" autoFocus onClick={() => location.reload()}>{tr("Recharger l'app")}</button>
          <button className="btn btn-soft" onClick={() => { location.hash = '#/'; this.setState({ error: null }); }}>{tr("Accueil")}</button>
          {!isKids && <button className="btn btn-soft" onClick={setAside}>{tr("Repartir sans mes données locales")}</button>}
        </Empty>
      </div>
    );
  }
}
