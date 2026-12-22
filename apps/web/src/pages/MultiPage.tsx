import { useEffect, useMemo, useRef, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { channelList, getItem, getStream, listLibraries } from '../direct/engine';
import { Multiview } from '../plugins';
import { cellOf, multiAvailable, multiStore } from '../lib/multiview';
import { visibleChannels } from '../lib/liveTv';
import { favoritesStore, settingsStore, useStore } from '../lib/store';
import { back, navigate, routes } from '../lib/router';
import { claimNativeForVideo, releaseNativeVideo } from '../player/nativeRadio';
import { audioCmd, audioStore } from '../player/audioStore';
import { Icon } from '../ui/icons';
import { Img } from '../ui/Img';
import { Sheet } from '../ui/Sheet';
import { toast, Toasts } from '../ui/toast';
import { tr } from '../i18n';

/** Mosaïque : deux à quatre chaînes en même temps. Un appui donne le son, un second appui ouvre la chaîne seule. */
export default function MultiPage() {
  const { refs, sound } = useStore(multiStore);
  const [items, setItems] = useState<Record<string, MediaItem>>({});
  const [states, setStates] = useState<Record<number, string>>({});
  const [wide, setWide] = useState(() => window.innerWidth >= window.innerHeight);
  const [picking, setPicking] = useState(refs.length < 2);
  const [bar, setBar] = useState(true);
  const hide = useRef<number>();
  const key = refs.join('|');
  const poke = () => {
    setBar(true);
    window.clearTimeout(hide.current);
    hide.current = window.setTimeout(() => setBar(false), 5000);
  };

  useEffect(() => {
    if (audioStore.get().playing) audioCmd({ type: 'toggle' });
    claimNativeForVideo();
    document.documentElement.classList.add('native-video');
    const on = () => setWide(window.innerWidth >= window.innerHeight);
    window.addEventListener('resize', on);
    poke();
    return () => {
      window.removeEventListener('resize', on);
      window.clearTimeout(hide.current);
      document.documentElement.classList.remove('native-video');
      releaseNativeVideo();
      void Multiview.close().catch(() => {});
    };
  }, []);

  useEffect(() => {
    let off = false;
    let sub: { remove: () => Promise<void> } | undefined;
    setStates({});
    if (!refs.length || !multiAvailable()) {
      void Multiview.close().catch(() => {});
      return;
    }
    void (async () => {
      const got = await Promise.all(refs.map(async (r) => {
        const [it, st] = await Promise.all([getItem(r).catch(() => null), getStream(r, { native: true }).catch(() => null)]);
        return { r, it, st };
      }));
      if (off) return;
      setItems(Object.fromEntries(got.filter((g) => g.it).map((g) => [g.r, g.it!])));
      const bad = got.filter((g) => !g.st?.url);
      if (bad.length) {
        // Chaîne disparue de la playlist : elle quitte la mosaïque
        multiStore.set((s) => ({ refs: s.refs.filter((r) => !bad.some((b) => b.r === r)), sound: 0 }));
        return;
      }
      sub = await Multiview.addListener('state', (e) => setStates((s) => ({ ...s, [e.index]: e.state })));
      if (off) return void sub.remove();
      await Multiview.open({ items: got.map((g) => ({ url: g.st!.url!, kind: g.st!.kind === 'hls' ? 'hls' : 'direct', headers: g.st!.extra?.headers as Record<string, string> | undefined })), sound: multiStore.get().sound });
    })().catch((e: Error) => toast(e.message, 'err'));
    return () => {
      off = true;
      void sub?.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const listen = (i: number) => {
    poke();
    if (i === sound) return navigate(routes.play(refs[i]));
    multiStore.set((s) => ({ ...s, sound: i }));
    void Multiview.sound({ index: i }).catch(() => {});
  };
  const remove = (r: string) => multiStore.set((s) => ({ refs: s.refs.filter((x) => x !== r), sound: 0 }));

  return (
    <div className="player native multi" onPointerMove={poke} onKeyDown={poke}>
      <Toasts />
      {refs.map((r, i) => {
        const c = cellOf(i, refs.length, wide);
        return (
          <div key={r} className={`multi-cell ${i === sound ? 'on' : ''}`} style={{ left: `${c.left}%`, top: `${c.top}%`, width: `${c.width}%`, height: `${c.height}%` }}>
            <button className="multi-hit" onClick={() => listen(i)} aria-label={i === sound ? tr("Ouvrir {0} en grand", [items[r]?.title ?? '']) : tr("Écouter {0}", [items[r]?.title ?? ''])}>
              {states[i] === 'error' ? <span className="multi-err"><Icon name="alert" size={26} />{tr("Chaîne indisponible")}</span> : states[i] !== 'playing' && <span className="spinner" />}
            </button>
            {(bar || states[i] === 'error') && (
              <div className="multi-name">
                {i === sound && <Icon name="volume" size={15} />}
                <span>{items[r]?.title ?? ''}</span>
                <button onClick={() => remove(r)} aria-label={tr("Retirer")}><Icon name="x" size={16} /></button>
              </div>
            )}
          </div>
        );
      })}
      {(bar || refs.length < 2) && (
        <div className="multi-bar">
          <button className="p-pill" onClick={() => back()}><Icon name="arrow-left" size={18} /> {tr("Retour")}</button>
          {refs.length < 4 && <button className="p-pill" onClick={() => setPicking(true)}><Icon name="plus" size={18} /> {tr("Ajouter une chaîne")}</button>}
        </div>
      )}
      {picking && <ChannelPicker taken={refs} onClose={() => setPicking(false)} onPick={(r) => { multiStore.set((s) => ({ ...s, refs: [...s.refs, r].slice(0, 4) })); if (refs.length >= 1) setPicking(false); }} />}
    </div>
  );
}

function ChannelPicker({ taken, onClose, onPick }: { taken: string[]; onClose: () => void; onPick: (ref: string) => void }) {
  const [all, setAll] = useState<MediaItem[] | null>(null);
  const [q, setQ] = useState('');
  const favs = useStore(favoritesStore);
  useEffect(() => {
    void (async () => {
      const srcs = [...new Set((await listLibraries()).filter((l) => l.type === 'channel').map((l) => l.provider))];
      const lists = await Promise.all(srcs.map((s) => channelList(`${s}:0`).catch(() => [] as MediaItem[])));
      setAll(visibleChannels(lists.flat(), settingsStore.get().groupChannels));
    })().catch(() => setAll([]));
  }, []);
  const shown = useMemo(() => {
    const ql = q.trim().toLowerCase();
    const l = (all ?? []).filter((c) => !taken.includes(c.id) && (!ql || c.title.toLowerCase().includes(ql)));
    return [...l.filter((c) => favs[c.id]), ...l.filter((c) => !favs[c.id])].slice(0, 150);
  }, [all, q, taken, favs]);
  return (
    <Sheet onClose={onClose} label={tr("Ajouter une chaîne")} over>
      <div className="sheet-title">{tr("Ajouter une chaîne")}</div>
      <div className="searchbar" style={{ height: 46, margin: '0 18px 10px' }}>
        <Icon name="search" size={18} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Chercher une chaîne…")} />
      </div>
      {!all && <div className="center" style={{ padding: 30 }}><div className="spinner sm" /></div>}
      {shown.map((c) => (
        <button key={c.id} className="list-item" style={{ margin: 0, width: '100%' }} onClick={() => onPick(c.id)}>
          <div className="list-thumb" style={{ width: 52, height: 38 }}><Img src={c.poster} fallback={<Icon name="live" size={18} />} /></div>
          <div className="list-body">
            <div className="list-title">{c.title}</div>
            {typeof c.extra?.nowTitle === 'string' && <div className="list-sub">{c.extra.nowTitle}</div>}
          </div>
          {favs[c.id] && <Icon name="bookmark-fill" size={15} />}
        </button>
      ))}
    </Sheet>
  );
}
