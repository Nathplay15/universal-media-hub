import { Fragment, useState, type ReactNode } from 'react';
import { useStore } from '../lib/store';
import { canLiveUpdate, downloadUpdate, install, installWeb, skipUpdate, updateStore, type UpdateInfo } from '../lib/updates';
import { APP_VERSION } from '../lib/version';
import { Sheet } from './Sheet';
import { Icon } from './icons';
import { toast } from './toast';
import { fmtBytes } from '../lib/downloads';
import { tr } from '../i18n';

/** Rendu très simple des notes de version (titres, listes, gras). */
function Notes({ text }: { text: string }) {
  const inline = (s: string): ReactNode[] => s.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith('**') ? <strong key={i}>{p.slice(2, -2)}</strong> : <Fragment key={i}>{p}</Fragment>));
  const blocks: ReactNode[] = [];
  let list: ReactNode[] = [];
  const flush = () => {
    if (list.length) blocks.push(<ul key={`u${blocks.length}`}>{list}</ul>);
    list = [];
  };
  for (const raw of text.split('\n')) {
    const l = raw.trim();
    if (!l) continue;
    if (/^[-*] /.test(l)) list.push(<li key={list.length}>{inline(l.slice(2))}</li>);
    else {
      flush();
      const h = /^#{1,4}\s+(.*)$/.exec(l);
      blocks.push(h ? <div key={blocks.length} className="upd-h">{inline(h[1])}</div> : <p key={blocks.length}>{inline(l)}</p>);
    }
  }
  flush();
  return <div className="upd-notes">{blocks}</div>;
}

export function UpdateSheet({ info: forced, onClose }: { info?: UpdateInfo; onClose?: () => void }) {
  const st = useStore(updateStore);
  const [hidden, setHidden] = useState(false);
  const info = forced ?? ('info' in st ? st.info : undefined);
  if (!info || (hidden && !forced) || (st.phase === 'idle' && !forced)) return null;
  const close = () => {
    setHidden(true);
    onClose?.();
  };
  // Mise à jour rapide (interface seule) d'abord ; après un échec, l'APK complet
  const quick = !!info.web && canLiveUpdate() && st.phase !== 'error' && !(st.phase === 'downloading' && st.dmId >= 0) && st.phase !== 'ready';
  const go = async () => {
    if (quick) return installWeb(info);
    if (st.phase === 'ready') {
      if (!(await install())) toast(tr("Autorise Media Hub à installer des applis, puis touche à nouveau « Installer »"), 'info', undefined, 6000);
      return;
    }
    await downloadUpdate(info);
  };
  return (
    <Sheet onClose={close} label={tr("Mise à jour disponible")}>
      <div className="upd-head">
        <span className="upd-ico"><Icon name="download" size={24} /></span>
        <div>
          <div className="sheet-title" style={{ padding: 0 }}>{tr("Media Hub {0}", [info.version])}{info.prerelease ? ' · bêta' : ''}</div>
          <div className="muted" style={{ fontSize: '.82rem' }}>{tr("Tu as la version {0}", [APP_VERSION])}{quick && info.web?.size ? ` · ${fmtBytes(info.web.size)}` : info.size ? ` · ${fmtBytes(info.size)}` : ''}</div>
          {quick && <div className="badge" style={{ marginTop: 6 }}><Icon name="zap" size={12} /> {tr("Mise à jour rapide, sans réinstaller")}</div>}
        </div>
      </div>
      {info.notes && <Notes text={info.notes} />}
      {st.phase === 'downloading' && (
        <div style={{ margin: '4px 20px 12px' }}>
          <div className="card-progress" style={{ position: 'static' }}><div style={{ width: `${Math.round(st.progress * 100)}%` }} /></div>
          <div className="muted" style={{ fontSize: '.78rem', marginTop: 6 }}>{tr("Téléchargement… {0} %", [Math.round(st.progress * 100)])}</div>
        </div>
      )}
      {st.phase === 'error' && <p style={{ margin: '0 20px 10px', color: 'var(--danger, #ff5a5f)', fontSize: '.85rem' }}>{st.message}</p>}
      <div className="upd-actions">
        {st.phase === 'downloading' && st.dmId < 0 ? (
          <p className="muted" style={{ margin: 0, fontSize: '.82rem', textAlign: 'center', width: '100%' }}>{tr("L'app va redémarrer toute seule sur la nouvelle version.")}</p>
        ) : st.phase === 'downloading' ? (
          <button className="btn btn-soft" onClick={close}>{tr("Continuer en arrière-plan")}</button>
        ) : (
          <>
            <button className="btn btn-accent" onClick={() => void go()}>
              <Icon name="download" size={18} /> {st.phase === 'ready' ? tr("Installer") : st.phase === 'error' ? tr("Réessayer") : tr("Mettre à jour")}
            </button>
            <button className="btn btn-soft" onClick={close}>{tr("Plus tard")}</button>
            {st.phase === 'available' && <button className="btn btn-sm" style={{ background: "transparent", color: "var(--text-3)" }} onClick={() => { skipUpdate(info); close(); }}>{tr("Ignorer cette version")}</button>}
          </>
        )}
      </div>
      <p className="muted" style={{ fontSize: '.74rem', margin: '0 20px 14px', textAlign: 'center' }}>{tr("Tes sources, réglages et téléchargements sont conservés.")}</p>
    </Sheet>
  );
}
