import { useEffect, useMemo, useRef, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { getItem } from '../direct/engine';
import { back } from '../lib/router';
import { photoCaption, photosAround } from '../lib/photos';
import { useImageSrc } from '../lib/nativeImage';
import { useStore } from '../lib/store';
import { castAvailable, castPage, castStore, pageDeviceStore, stopCast } from '../lib/cast';
import { Cast, castCancelled } from '../plugins';
import { showCastPicker } from '../ui/CastUi';
import { Icon } from '../ui/icons';
import { toast } from '../ui/toast';
import { tr } from '../i18n';

const EVERY = 5000;
/** Photos gardées de part et d'autre : une chronologie peut en compter des milliers */
const SPAN = 150;

function Shot({ it, near, zoomed, onZoom }: { it: MediaItem; near: boolean; zoomed: boolean; onZoom: () => void }) {
  const src = useImageSrc(near ? it.backdrop ?? it.poster : undefined);
  const [failed, setFailed] = useState(false);
  return (
    <div className={`rd-page ${zoomed ? 'zoom' : ''}`} onDoubleClick={onZoom}>
      {failed ? <div className="rd-ph">{tr("Photo illisible")}</div> : src ? <img src={src} alt={it.title} draggable={false} onError={() => setFailed(true)} /> : near ? <div className="spinner" /> : null}
    </div>
  );
}

/** Photo en plein écran : glisser pour passer à la suivante, diaporama, envoi sur la télé */
export default function PhotoPage({ refId, show }: { refId: string; show: boolean }) {
  const [list, setList] = useState<MediaItem[]>(() => {
    const all = photosAround(refId);
    const at = all.findIndex((i) => i.id === refId);
    return all.slice(Math.max(0, at - SPAN), at + SPAN + 1);
  });
  const [i, setI] = useState(() => Math.max(0, list.findIndex((x) => x.id === refId)));
  const [ui, setUi] = useState(!show);
  const [play, setPlay] = useState(show);
  const [zoom, setZoom] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const at = useRef(i);
  at.current = i;
  useEffect(() => {
    if (list.length) return;
    getItem(refId).then((it) => (it ? setList([it]) : setError(tr("Photo introuvable")))).catch((e: Error) => setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refId]);
  const goTo = (n: number, smooth = true) => {
    const el = box.current;
    if (!el || !list.length) return;
    const k = (n + list.length) % list.length;
    setZoom(false);
    el.scrollTo({ left: k * el.clientWidth, behavior: smooth && Math.abs(k - at.current) === 1 ? 'smooth' : 'auto' });
    if (!smooth || Math.abs(k - at.current) !== 1) setI(k);
  };
  useEffect(() => {
    goTo(at.current, false);
    const on = () => goTo(at.current, false);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.length]);
  useEffect(() => {
    if (!play || zoom || list.length < 2) return;
    const t = window.setTimeout(() => goTo(at.current + 1), EVERY);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [play, i, zoom, list.length]);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (document.querySelector('.sheet')) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        goTo(at.current + (e.key === 'ArrowRight' ? 1 : -1));
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') setUi(true);
      else if (e.key === 'MediaPlayPause' || e.key === ' ') setPlay((x) => !x);
    };
    window.addEventListener('keydown', on, true);
    return () => window.removeEventListener('keydown', on, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.length]);
  // Écran gardé allumé pendant le diaporama
  useEffect(() => {
    if (!play) return;
    let lock: { release: () => Promise<void> } | undefined;
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } };
    void nav.wakeLock?.request('screen').then((l) => (lock = l)).catch(() => {});
    return () => void lock?.release().catch(() => {});
  }, [play]);

  const info = useMemo(() => ({ count: list.length, start: 0, pageUrl: (n: number) => list[n].backdrop ?? list[n].poster ?? '' }), [list]);
  const tv = useStore(pageDeviceStore);
  useEffect(() => {
    if (!tv || !list.length) return;
    const t = window.setTimeout(() => void castPage(list[i], info, i, tv).catch((e: Error) => !castCancelled(e) && toast(e.message, 'err', undefined, 7000)), 200);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tv?.id, i, info]);
  useEffect(() => () => {
    pageDeviceStore.set(null);
    if (castStore.get().photo) void stopCast();
  }, []);
  const it = list[i];
  return (
    <div className={`reader ${ui ? '' : 'ui-hidden'}`}>
      {error && <div className="center" style={{ height: '100%' }}>{error}</div>}
      <div
        ref={box}
        className={`rd-scroll h ${zoom ? 'zoomed' : ''}`}
        onScroll={(e) => {
          const n = Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth);
          if (n !== at.current && n < list.length) setI(n);
        }}
        onClick={() => !zoom && setUi((u) => !u)}
      >
        {list.map((x, n) => <Shot key={x.id} it={x} near={Math.abs(n - i) <= 2} zoomed={zoom && n === i} onZoom={() => setZoom((z) => !z)} />)}
      </div>
      <div className="rd-top">
        <button className="icon-btn glass" onClick={() => back()} aria-label={tr("Retour")}><Icon name="arrow-left" size={22} /></button>
        <div className="rd-title" style={{ flex: 1 }}>
          <div className="t">{it ? photoCaption(it) || it.title : ''}</div>
          {list.length > 1 && <div className="s">{i + 1} / {list.length}{tv ? ` · ${tv.name}` : ''}</div>}
        </div>
        {list.length > 1 && <button className={`icon-btn glass ${play ? 'on' : ''}`} onClick={() => setPlay(!play)} aria-label={play ? tr("Arrêter le diaporama") : tr("Diaporama")}><Icon name={play ? 'pause' : 'play'} size={22} /></button>}
        {it && castAvailable() && <button className={`icon-btn glass ${tv ? 'on' : ''}`} onClick={() => showCastPicker({ item: it, only: 'devices', pick: async (d) => { if (d.kind === 'chromecast') await Cast.pick(); pageDeviceStore.set(d); } })} aria-label={tr("Lire sur un autre appareil")}><Icon name="cast" size={22} /></button>}
      </div>
    </div>
  );
}
