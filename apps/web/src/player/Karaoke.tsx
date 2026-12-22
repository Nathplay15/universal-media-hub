import { useEffect, useRef, useState } from 'react';
import type { LyricLine } from '../direct/types';
import { Icon } from '../ui/icons';
import { tr } from '../i18n';
import { useBackClose } from '../lib/backClose';
import { translateLines } from '../lib/translate';
import { toast } from '../ui/toast';

/**
 * Paroles en plein écran façon karaoké : grande typo, la ligne en cours se
 * remplit au rythme de la chanson (interpolée entre son début et la ligne
 * suivante), écran maintenu allumé, toucher une ligne = y aller.
 */
export function Karaoke({ trackId, lines, time, title, sub, art, playing, onSeek, onToggle, onClose }: {
  trackId: string;
  lines: LyricLine[];
  /** Position en secondes, lue à chaque image (plus fluide que l'état React) */
  time: () => number;
  title: string;
  sub: string;
  art?: string;
  playing: boolean;
  onSeek: (t: number) => void;
  onToggle: () => void;
  onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const idx = useRef(-2);
  // Traduction ligne à ligne, sous chaque ligne (gardée allumée pour les morceaux suivants)
  const [trOn, setTrOn] = useState(() => localStorage.getItem('umh_lyrics_tr_on') === '1');
  const [trans, setTrans] = useState<string[] | null>(null);
  const [trBusy, setTrBusy] = useState(false);
  useEffect(() => {
    setTrans(null);
    if (!trOn) return;
    let off = false;
    setTrBusy(true);
    translateLines(trackId, lines.map((l) => l.text))
      .then((r) => {
        if (off) return;
        setTrans(r);
        if (!r) toast(tr("Les paroles sont déjà dans ta langue"), 'info');
      })
      .catch(() => !off && toast(tr("Traduction indisponible pour le moment"), 'err'))
      .finally(() => !off && setTrBusy(false));
    return () => {
      off = true;
    };
  }, [trackId, lines, trOn]);
  const toggleTr = () => {
    const v = !trOn;
    localStorage.setItem('umh_lyrics_tr_on', v ? '1' : '0');
    setTrOn(v);
  };

  // Écran allumé tant que le karaoké est ouvert
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } };
    const get = () => void nav.wakeLock?.request('screen').then((l) => { lock = l; }).catch(() => {});
    get();
    const vis = () => document.visibilityState === 'visible' && get();
    document.addEventListener('visibilitychange', vis);
    return () => { document.removeEventListener('visibilitychange', vis); void lock?.release().catch(() => {}); };
  }, []);

  // Retour / Échap ferme (Retour d'Android passe par l'historique)
  useBackClose(true, onClose);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' || e.key === 'GoBack' || e.key === 'BrowserBack') { e.preventDefault(); onClose(); } };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  // Boucle d'animation : ligne active + remplissage progressif
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const t = time() + 0.15;
      let i = -1;
      for (let j = 0; j < lines.length; j++) { const s = lines[j].start; if (s !== undefined && s <= t) i = j; }
      const el = box.current;
      if (el) {
        if (i !== idx.current) {
          const kids = el.children;
          for (let j = 0; j < kids.length; j++) {
            const c = kids[j] as HTMLElement;
            c.className = j === i ? 'on' : j < i ? 'past' : '';
            if (j !== i) c.style.removeProperty('--k');
          }
          const line = kids[i] as HTMLElement | undefined;
          if (line) el.scrollTo({ top: line.offsetTop - el.clientHeight * 0.38 + line.clientHeight / 2, behavior: idx.current === -2 ? 'auto' : 'smooth' });
          idx.current = i;
        }
        const line = el.children[i] as HTMLElement | undefined;
        if (line) {
          const start = lines[i].start ?? 0;
          const next = lines.slice(i + 1).find((l) => l.start !== undefined)?.start;
          // Une ligne dure au plus ~8 s (évite un remplissage interminable avant un solo)
          const end = Math.min(next ?? start + 5, start + Math.max(1.2, Math.min(8, ((next ?? start + 5) - start) * 0.92)));
          const k = Math.max(0, Math.min(1, (t - start) / Math.max(0.4, end - start)));
          line.style.setProperty('--k', `${(k * 100).toFixed(1)}%`);
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [lines, time]);

  return (
    <div className="karaoke" role="dialog" aria-label={tr("Paroles en plein écran")}>
      <div className="karaoke-bg" style={{ backgroundImage: art ? `url("${art}")` : undefined }} />
      <div className="karaoke-top">
        <div className="b">
          <div className="t">{title}</div>
          <div className="s">{sub}</div>
        </div>
        <button className={`pbtn ${trOn ? 'on' : ''}`} onClick={toggleTr} aria-label={tr("Traduire les paroles")} aria-pressed={trOn}>{trBusy ? <div className="spinner sm" /> : <Icon name="globe" size={24} />}</button>
        <button className="pbtn" onClick={onToggle} aria-label={playing ? tr("Pause") : tr("Lecture")}><Icon name={playing ? 'pause' : 'play'} size={26} /></button>
        <button className="pbtn" onClick={onClose} aria-label={tr("Fermer")}><Icon name="x" size={26} /></button>
      </div>
      <div className="karaoke-lines" ref={box}>
        {lines.map((l, i) => (
          <p key={i} tabIndex={-1} onClick={() => l.start !== undefined && onSeek(l.start)}><span>{l.text || '♪'}</span>{trans?.[i] ? <small className="k-tr">{trans[i]}</small> : null}</p>
        ))}
      </div>
    </div>
  );
}
