import { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import { getStream, reportPlayback } from '../direct/engine';
import { recordPlayStart, recordProgress, useStore } from '../lib/store';
import { fmtClock } from '../lib/format';
import { haptic } from '../lib/theme';
import { Icon } from '../ui/icons';
import { Img } from '../ui/Img';
import { Sheet, SheetItem } from '../ui/Sheet';
import { toast } from '../ui/toast';
import { audioStore, closeAudio, jumpTo, onAudioCmd, removeFromQueue, skip } from './audioStore';
import { useImageSrc } from '../lib/nativeImage';
import { tr } from '../i18n';

const RATES = [0.75, 1, 1.25, 1.5, 1.75, 2];
const SLEEP = [15, 30, 45, 60, 90];

/** Livre audio ou podcast : sauts de 15/30 s, reprise de la position serveur */
const spoken = (it?: { type: string; extra?: Record<string, unknown> }) => !!it && (it.type === 'book' || it.type === 'podcast' || it.type === 'episode' || !!it.extra?.podcast);

export function AudioPlayer({ hidden }: { hidden?: boolean }) {
  const st = useStore(audioStore);
  const el = useRef<HTMLAudioElement>(null);
  const hls = useRef<Hls | null>(null);
  const loadedNonce = useRef(-1);
  const lastTick = useRef(0);
  const [queueOpen, setQueueOpen] = useState(false);
  const [drag, setDrag] = useState<number | null>(null);
  const [chapters, setChapters] = useState<{ start: number; title: string }[]>([]);
  const [panel, setPanel] = useState<'chapters' | 'sleep' | null>(null);
  /** Minuterie : heure d'arrêt (ms) ou fin du chapitre en cours */
  const [sleepAt, setSleepAt] = useState<number | 'chapter' | null>(null);
  const sleepRef = useRef(sleepAt);
  sleepRef.current = sleepAt;
  const chaptersRef = useRef(chapters);
  chaptersRef.current = chapters;
  const cur = st.queue[st.index];
  const art = useImageSrc(cur?.poster);

  // Mini-lecteur visible → réserve de la place en bas de page
  useEffect(() => {
    document.documentElement.style.setProperty('--mini-h', cur && !hidden ? '80px' : '0px');
  }, [cur, hidden]);

  /* ------------------------------------------------------------ Chargement */
  useEffect(() => {
    const a = el.current;
    if (!a || !cur || loadedNonce.current === st.nonce) return;
    loadedNonce.current = st.nonce;
    let alive = true;
    audioStore.set((s) => ({ ...s, buffering: true, error: undefined }));
    getStream(cur.id)
      .then((stream) => {
        if (!alive || !stream.url) throw new Error(tr("Aucun flux audio"));
        hls.current?.destroy();
        hls.current = null;
        setChapters(stream.chapters ?? []);
        const headers = stream.extra?.headers as Record<string, string> | undefined;
        const isHls = stream.kind === 'hls' || /\.m3u8/i.test(stream.url);
        if (isHls && Hls.isSupported() && (headers || !a.canPlayType('application/vnd.apple.mpegurl'))) {
          const h = new Hls(headers ? { xhrSetup: (x) => Object.entries(headers).forEach(([k, v]) => x.setRequestHeader(k, v)) } : {});
          h.loadSource(stream.url);
          h.attachMedia(a);
          hls.current = h;
        } else a.src = stream.url;
        a.playbackRate = audioStore.get().rate;
        const resume = audioStore.get().position;
        const startAt = resume > 3 ? resume : stream.startPosition && spoken(cur) ? stream.startPosition : 0;
        if (startAt > 0) {
          // La position n'est prise en compte qu'une fois les métadonnées chargées
          const go = () => {
            if (a.currentTime < startAt - 2) a.currentTime = startAt;
          };
          if (a.readyState >= 1) go();
          else a.addEventListener('loadedmetadata', go, { once: true });
        }
        recordPlayStart(cur);
        void reportPlayback(cur.id, 'start', 0, stream.duration ?? cur.duration ?? 0);
        if (audioStore.get().playing) void a.play().catch(() => audioStore.set((s) => ({ ...s, playing: false })));
      })
      .catch((e: Error) => {
        if (!alive) return;
        audioStore.set((s) => ({ ...s, buffering: false, error: e.message, playing: false }));
        toast(e.message, 'err');
      });
    return () => {
      alive = false;
    };
  }, [cur, st.nonce]);

  // Play/pause piloté par le store
  useEffect(() => {
    const a = el.current;
    if (!a || !a.src) return;
    if (st.playing && a.paused) void a.play().catch(() => {});
    if (!st.playing && !a.paused) a.pause();
  }, [st.playing]);

  useEffect(() => {
    if (el.current) el.current.playbackRate = st.rate;
  }, [st.rate]);

  // Commandes externes
  useEffect(
    () =>
      onAudioCmd((c) => {
        const a = el.current;
        if (!a) return;
        if (c.type === 'toggle') audioStore.set((s) => ({ ...s, playing: !s.playing }));
        else if (c.type === 'seek') a.currentTime = c.to;
        else if (c.type === 'seekBy') a.currentTime = Math.max(0, a.currentTime + c.by);
        else if (c.type === 'stop') {
          a.pause();
          a.removeAttribute('src');
          a.load();
          hls.current?.destroy();
          hls.current = null;
          loadedNonce.current = -1;
        }
      }),
    [],
  );

  /* ------------------------------------------------------------ Événements */
  useEffect(() => {
    const a = el.current;
    if (!a) return;
    let lastSave = 0;
    const onTime = () => {
      const s = audioStore.get();
      const item = s.queue[s.index];
      audioStore.set((x) => ({ ...x, position: a.currentTime, duration: isFinite(a.duration) ? a.duration : x.duration }));
      const sl = sleepRef.current;
      if (sl !== null && !a.paused) {
        const chs = chaptersRef.current;
        const nextCh = chs.find((c) => c.start > a.currentTime + 0.5);
        const due = sl === 'chapter' ? !!nextCh && a.currentTime >= nextCh.start - 0.4 : Date.now() >= sl;
        if (due) {
          setSleepAt(null);
          audioStore.set((x) => ({ ...x, playing: false }));
          toast(tr("Minuterie : lecture en pause"), 'info');
        }
      }
      if (item && Date.now() - lastSave > 10000 && a.duration && isFinite(a.duration)) {
        lastSave = Date.now();
        const delta = Math.max(0, Math.min(15, a.currentTime - lastTick.current));
        lastTick.current = a.currentTime;
        recordProgress(item, a.currentTime, a.duration, delta);
        void reportPlayback(item.id, 'progress', a.currentTime, a.duration, { paused: a.paused });
      }
    };
    const onEnded = () => {
      const s = audioStore.get();
      const item = s.queue[s.index];
      if (item) {
        recordProgress(item, a.duration, a.duration, 0);
        void reportPlayback(item.id, 'stop', a.duration, a.duration);
      }
      if (s.repeat === 'one') {
        a.currentTime = 0;
        void a.play();
      } else skip(1);
    };
    const onPlaying = () => audioStore.set((s) => ({ ...s, buffering: false, playing: true }));
    const onWaiting = () => audioStore.set((s) => ({ ...s, buffering: true }));
    const onPause = () => {
      if (!a.ended) audioStore.set((s) => ({ ...s, playing: false }));
    };
    const onError = () => {
      if (!a.getAttribute('src') && !hls.current) return;
      audioStore.set((s) => ({ ...s, buffering: false, playing: false, error: tr("Format audio non pris en charge") }));
      toast(tr("Impossible de lire ce morceau"), 'err', { label: tr("Suivant"), run: () => skip(1) });
    };
    a.addEventListener('timeupdate', onTime);
    a.addEventListener('ended', onEnded);
    a.addEventListener('playing', onPlaying);
    a.addEventListener('waiting', onWaiting);
    a.addEventListener('pause', onPause);
    a.addEventListener('error', onError);
    return () => {
      a.removeEventListener('timeupdate', onTime);
      a.removeEventListener('ended', onEnded);
      a.removeEventListener('playing', onPlaying);
      a.removeEventListener('waiting', onWaiting);
      a.removeEventListener('pause', onPause);
      a.removeEventListener('error', onError);
    };
  }, []);

  /* --------------------------------------------------------- Media Session */
  useEffect(() => {
    const ms = navigator.mediaSession;
    if (!ms || !cur) return;
    const art = cur.poster ?? cur.thumb;
    ms.metadata = new MediaMetadata({ title: cur.title, artist: cur.artist ?? cur.seriesTitle ?? '', album: cur.album ?? '', artwork: art ? [{ src: art, sizes: '512x512' }] : [] });
    ms.setActionHandler('play', () => audioStore.set((s) => ({ ...s, playing: true })));
    ms.setActionHandler('pause', () => audioStore.set((s) => ({ ...s, playing: false })));
    ms.setActionHandler('nexttrack', () => skip(1));
    ms.setActionHandler('previoustrack', () => skip(-1));
    ms.setActionHandler('seekto', (d) => {
      if (el.current && d.seekTime !== undefined) el.current.currentTime = d.seekTime;
    });
    ms.setActionHandler('seekbackward', () => el.current && (el.current.currentTime -= 15));
    ms.setActionHandler('seekforward', () => el.current && (el.current.currentTime += 30));
  }, [cur]);

  useEffect(() => {
    if (navigator.mediaSession) navigator.mediaSession.playbackState = st.playing ? 'playing' : 'paused';
  }, [st.playing]);

  const toggle = () => {
    haptic(10);
    audioStore.set((s) => ({ ...s, playing: !s.playing }));
  };
  const setExpanded = (v: boolean) => audioStore.set((s) => ({ ...s, expanded: v }));
  const isPodcast = spoken(cur);
  const chIndex = chapters.reduce((acc, c, i) => (c.start <= (drag ?? st.position) + 0.5 ? i : acc), -1);
  const seek = (t: number) => el.current && (el.current.currentTime = t);
  const pos = drag ?? st.position;
  const pct = st.duration ? (pos / st.duration) * 100 : 0;
  const sub = cur ? cur.artist ?? cur.seriesTitle ?? cur.album ?? '' : '';

  return (
    <>
      <audio ref={el} preload="auto" />
      {cur && !hidden && !st.expanded && (
        <div className="mini" role="region" aria-label={tr("Lecteur audio")}>
          <button style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1, minWidth: 0 }} onClick={() => setExpanded(true)}>
            {cur.poster ? <img src={art} alt="" /> : <div className="ph"><Icon name="music" size={20} /></div>}
            <div className="b">
              <div className="t">{cur.title}</div>
              <div className="s">{st.error ?? sub}</div>
            </div>
          </button>
          <button className="icon-btn" onClick={toggle} aria-label={st.playing ? tr("Pause") : tr("Lecture")}>
            {st.buffering && st.playing ? <div className="spinner sm" /> : <Icon name={st.playing ? 'pause' : 'play'} size={24} />}
          </button>
          <button className="icon-btn" onClick={() => skip(1)} aria-label={tr("Suivant")}><Icon name="skip-fwd" size={22} /></button>
          <div className="prog"><div style={{ width: `${pct}%` }} /></div>
        </div>
      )}

      {cur && !hidden && st.expanded && (
        <div className="np" role="dialog" aria-label={tr("En cours de lecture")}>
          <div className="np-bg" style={{ backgroundImage: art ? `url("${art}")` : undefined }} />
          <div className="np-top">
            <button className="pbtn" onClick={() => setExpanded(false)} aria-label={tr("Réduire")}><Icon name="chevron-down" size={28} /></button>
            <div className="k">{cur.type === 'book' ? tr("Livre audio") : isPodcast ? tr("Podcast") : tr("En cours de lecture")}<div style={{ textTransform: 'none', letterSpacing: 0, fontWeight: 650, opacity: 0.85, marginTop: 2 }}>{st.index + 1} / {st.queue.length}</div></div>
            <button className="pbtn" onClick={closeAudio} aria-label={tr("Fermer")}><Icon name="x" size={24} /></button>
          </div>
          <div className="np-body">
            <div className={`np-art ${st.playing ? '' : 'paused'}`}>
              <Img src={cur.poster ?? cur.thumb} fallback={<Icon name={isPodcast ? 'podcast' : 'music'} size={80} />} />
            </div>
            <div className="np-info">
              <div className="t">{cur.title}</div>
              <div className="a">{chIndex >= 0 ? `${chapters[chIndex].title} · ${sub}` : sub}</div>
            </div>
            {!isFinite(st.duration) || (!st.duration && !!cur?.extra?.radio) ? (
              <div className="np-time" style={{ justifyContent: 'center' }}><span className="badge">{tr("● En direct")}</span></div>
            ) : <div>
              <input
                type="range"
                className="np-range"
                min={0}
                max={st.duration || 1}
                step={0.5}
                value={pos}
                onChange={(e) => setDrag(+e.target.value)}
                onPointerUp={() => {
                  if (drag !== null && el.current) el.current.currentTime = drag;
                  setDrag(null);
                }}
                onKeyUp={() => {
                  if (drag !== null && el.current) el.current.currentTime = drag;
                  setDrag(null);
                }}
                style={{ width: '100%', ['--pct' as string]: `${pct}%` }}
                aria-label={tr("Position")}
              />
              <div className="np-time">
                <span>{fmtClock(pos)}</span>
                <span>-{fmtClock(Math.max(0, st.duration - pos))}</span>
              </div>
            </div>}
            <div className="np-ctrl">
              {isPodcast ? (
                <button className="pbtn" onClick={() => el.current && (el.current.currentTime -= 15)} aria-label={tr("-15 s")}><Icon name="rotate-ccw" size={26} /></button>
              ) : (
                <button className={`pbtn ${st.shuffle ? 'on' : ''}`} onClick={() => audioStore.set((s) => ({ ...s, shuffle: !s.shuffle }))} aria-label={tr("Aléatoire")}><Icon name="shuffle" size={22} /></button>
              )}
              <button className="pbtn" onClick={() => skip(-1)} aria-label={tr("Précédent")}><Icon name="skip-back" size={30} /></button>
              <button className="play" onClick={toggle} aria-label={st.playing ? tr("Pause") : tr("Lecture")}>
                {st.buffering && st.playing ? <div className="spinner" style={{ borderTopColor: '#000' }} /> : <Icon name={st.playing ? 'pause' : 'play'} size={34} />}
              </button>
              <button className="pbtn" onClick={() => skip(1)} aria-label={tr("Suivant")}><Icon name="skip-fwd" size={30} /></button>
              {isPodcast ? (
                <button className="pbtn" onClick={() => el.current && (el.current.currentTime += 30)} aria-label={tr("+30 s")}><Icon name="rotate-cw" size={26} /></button>
              ) : (
                <button className={`pbtn ${st.repeat !== 'off' ? 'on' : ''}`} onClick={() => audioStore.set((s) => ({ ...s, repeat: s.repeat === 'off' ? 'all' : s.repeat === 'all' ? 'one' : 'off' }))} aria-label={tr("Répéter")}>
                  <Icon name={st.repeat === 'one' ? 'repeat-one' : 'repeat'} size={22} />
                </button>
              )}
            </div>
          </div>
          <div className="np-extra">
            <button className="pbtn" onClick={() => { const i = RATES.indexOf(st.rate); audioStore.set((s) => ({ ...s, rate: RATES[(i + 1) % RATES.length] })); }} aria-label={tr("Vitesse")} style={{ fontWeight: 800, fontSize: '.9rem', width: 'auto', padding: '0 12px' }}>
              {st.rate}×
            </button>
            {chapters.length > 1 && <button className="pbtn" onClick={() => setPanel('chapters')} aria-label={tr("Chapitres")}><Icon name="list" size={24} /></button>}
            <button className={`pbtn ${sleepAt !== null ? 'on' : ''}`} onClick={() => setPanel('sleep')} aria-label={tr("Minuterie de sommeil")}><Icon name="moon" size={22} /></button>
            <button className="pbtn" onClick={() => setQueueOpen(true)} aria-label={tr("File d'attente")}><Icon name="queue" size={24} /></button>
          </div>
        </div>
      )}

      {panel === 'chapters' && (
        <Sheet onClose={() => setPanel(null)} label={tr("Chapitres")} wide>
          <div className="sheet-title">{tr("Chapitres ·")} {chapters.length}</div>
          {chapters.map((c, i) => (
            <SheetItem key={`${c.start}-${i}`} icon={<Icon name="bookmark" />} active={i === chIndex} label={c.title || tr("Chapitre {0}", [i + 1])} right={fmtClock(c.start)} onClick={() => { seek(c.start); setPanel(null); }} />
          ))}
        </Sheet>
      )}

      {panel === 'sleep' && (
        <Sheet onClose={() => setPanel(null)} label={tr("Minuterie de sommeil")}>
          <div className="sheet-title">{tr("Minuterie de sommeil")}</div>
          <SheetItem icon={<Icon name={sleepAt === null ? 'check' : 'x'} />} active={sleepAt === null} label={tr("Désactivée")} onClick={() => { setSleepAt(null); setPanel(null); }} />
          {SLEEP.map((m) => (
            <SheetItem key={m} icon={<Icon name="timer" />} label={`${m} minutes`} onClick={() => { setSleepAt(Date.now() + m * 60000); setPanel(null); toast(tr("Pause dans {0} min", [m]), 'ok'); }} />
          ))}
          {chapters.length > 1 && <SheetItem icon={<Icon name={sleepAt === 'chapter' ? 'check' : 'moon'} />} active={sleepAt === 'chapter'} label={tr("À la fin du chapitre")} onClick={() => { setSleepAt('chapter'); setPanel(null); toast(tr("Pause à la fin du chapitre"), 'ok'); }} />}
          {typeof sleepAt === 'number' && <div className="section-sub" style={{ padding: '10px 18px' }}>{tr("Pause dans")} {Math.max(1, Math.round((sleepAt - Date.now()) / 60000))} min</div>}
        </Sheet>
      )}

      {queueOpen && (
        <Sheet onClose={() => setQueueOpen(false)} label={tr("File d'attente")} wide>
          <div className="sheet-title">{tr("File d'attente ·")} {st.queue.length}</div>
          {st.queue.map((q, i) => (
            <div key={`${q.id}-${i}`} className={`list-item ${i === st.index ? 'playing' : ''}`} style={{ margin: 0, borderRadius: 0, padding: '8px 18px' }}>
              <button style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1, minWidth: 0, textAlign: 'left' }} onClick={() => jumpTo(i)}>
                <div className="list-thumb sq"><Img src={q.poster} fallback={<Icon name="music" size={18} />} /></div>
                <div className="list-body">
                  <div className="list-title" style={{ color: i === st.index ? 'var(--accent-2)' : undefined }}>{q.title}</div>
                  <div className="list-sub">{q.artist ?? q.seriesTitle ?? ''}{q.duration ? ` · ${fmtClock(q.duration)}` : ''}</div>
                </div>
              </button>
              {i !== st.index && <button className="icon-btn" onClick={() => removeFromQueue(i)} aria-label={tr("Retirer")}><Icon name="x" size={18} /></button>}
            </div>
          ))}
        </Sheet>
      )}
    </>
  );
}
