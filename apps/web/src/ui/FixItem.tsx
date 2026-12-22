import { useEffect, useState } from 'react';
import { splitRef, type MediaItem } from '@umh/types';
import { providerFor } from '../direct/engine';
import type { IdentifyHit, ItemFixer } from '../direct/types';
import { createStore, useStore } from '../lib/store';
import { Sheet, SheetItem } from './Sheet';
import { Icon } from './icons';
import { Img } from './Img';
import { toast } from './toast';
import { tr } from '../i18n';

const fixStore = createStore<MediaItem | null>('', null);
export const showFix = (it: MediaItem) => fixStore.set(it);

const adminMemo = new Map<string, Promise<boolean>>();
/** Films et séries d'un Jellyfin (ou Emby) dont ce compte est administrateur */
export async function canFix(it: MediaItem): Promise<boolean> {
  if (it.type !== 'movie' && it.type !== 'show') return false;
  const p = await providerFor(it.provider).catch(() => null);
  if (!p?.fixer || !p.isAdmin) return false;
  let a = adminMemo.get(it.provider);
  if (!a) {
    a = p.isAdmin();
    adminMemo.set(it.provider, a);
  }
  return a;
}

export function FixItemHost() {
  const it = useStore(fixStore);
  return it ? <FixSheet key={it.id} it={it} /> : null;
}

function FixSheet({ it }: { it: MediaItem }) {
  const id = splitRef(it.id).localId;
  const close = () => fixStore.set(null);
  const [mode, setMode] = useState<'menu' | 'identify' | 'poster'>('menu');
  const [name, setName] = useState(it.title);
  const [year, setYear] = useState(it.year ? String(it.year) : '');
  const [hits, setHits] = useState<IdentifyHit[] | null>(null);
  const [images, setImages] = useState<{ url: string; thumb: string; lang?: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const fixer = async (): Promise<ItemFixer> => (await providerFor(it.provider)).fixer!();
  const run = async (f: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await f();
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };
  const done = (msg: string) => {
    toast(msg, 'ok');
    close();
    // La fiche ouverte se relit une fois que le serveur a fini
    window.setTimeout(() => window.dispatchEvent(new CustomEvent('umh-item-fixed', { detail: it.id })), 2500);
  };
  const y = /^\d{4}$/.test(year.trim()) ? Number(year) : undefined;
  const search = () => run(async () => setHits(await (await fixer()).identify(id, it.type === 'show' ? 'show' : 'movie', name.trim(), y)));
  useEffect(() => {
    if (mode === 'poster' && !images) void run(async () => setImages(await (await fixer()).images(id)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);
  return (
    <Sheet onClose={close} label={tr("Corriger la fiche")} wide={mode === 'poster'}>
      <div className="sheet-title">{tr("Corriger la fiche")}</div>
      {mode !== 'poster' && (
        <div className="form" style={{ margin: '0 20px 12px' }}>
          <div className="field"><label htmlFor="f-fix-t">{tr("Titre")}</label><input id="f-fix-t" value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className="field"><label htmlFor="f-fix-y">{tr("Année")}</label><input id="f-fix-y" value={year} inputMode="numeric" onChange={(e) => setYear(e.target.value)} /></div>
        </div>
      )}
      {mode === 'menu' && (
        <>
          <SheetItem icon={<Icon name="check" />} label={tr("Enregistrer ce titre")} onClick={() => !busy && name.trim() && void run(async () => { await (await fixer()).rename(id, name.trim(), y); done(tr("Titre corrigé sur le serveur")); })} />
          <SheetItem icon={<Icon name="search" />} label={tr("Ce n'est pas le bon film : identifier")} onClick={() => { setMode('identify'); void search(); }} />
          <SheetItem icon={<Icon name="image" />} label={tr("Choisir une autre affiche")} onClick={() => setMode('poster')} />
          <SheetItem icon={<Icon name="refresh" />} label={tr("Recharger les informations")} onClick={() => !busy && void run(async () => { await (await fixer()).refresh(id); done(tr("Le serveur recharge les informations")); })} />
        </>
      )}
      {mode === 'identify' && <div style={{ margin: '0 20px 12px' }}><button className="btn btn-accent btn-sm" disabled={busy} onClick={() => void search()}><Icon name="search" size={16} /> {tr("Chercher")}</button></div>}
      {busy && <div className="center" style={{ padding: 20 }}><div className="spinner sm" /></div>}
      {mode === 'identify' && !busy && hits?.length === 0 && <p className="muted" style={{ margin: '0 20px 14px' }}>{tr("Rien trouvé. Essaie le titre original, ou sans l'année.")}</p>}
      {mode === 'identify' && !busy && hits?.map((h, i) => (
        <button key={i} className="list-item" style={{ margin: 0, width: '100%' }} onClick={() => void run(async () => { await (await fixer()).apply(id, h); done(tr("Fiche remplacée par « {0} »", [h.name])); })}>
          <div className="list-thumb"><Img src={h.image} fallback={<Icon name="film" size={20} />} /></div>
          <div className="list-body"><div className="list-title">{h.name}{h.year ? ` (${h.year})` : ''}</div><div className="list-sub">{h.overview?.slice(0, 90)}</div></div>
        </button>
      ))}
      {mode === 'poster' && !busy && images?.length === 0 && <p className="muted" style={{ margin: '0 20px 14px' }}>{tr("Le serveur n'a trouvé aucune autre affiche.")}</p>}
      {mode === 'poster' && !busy && (
        <div className="fix-posters">
          {images?.map((im) => <button key={im.url} onClick={() => void run(async () => { await (await fixer()).setImage(id, im.url); done(tr("Affiche changée")); })} aria-label={im.lang ?? tr("Affiche")}><Img src={im.thumb} /></button>)}
        </div>
      )}
    </Sheet>
  );
}
