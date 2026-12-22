import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ReaderInfo } from '../direct/types';
import { Capacitor } from '@capacitor/core';
import { setSetting, useSettings, type Settings } from '../lib/store';
import { Sheet } from '../ui/Sheet';
import { Icon } from '../ui/icons';
import { tr } from '../i18n';
import { Thumb } from './Pages';
import { bubblesReady, type Script } from './bubbles';

function Line({ label, children }: { label: string; children: ReactNode }) {
  return <div className="rd-line"><div className="rd-label">{label}</div><div className="chip-row">{children}</div></div>;
}
function Pick<K extends keyof Settings>({ k, options }: { k: K; options: [Settings[K], string][] }) {
  const v = useSettings()[k];
  return <>{options.map(([o, l]) => <button key={String(o)} className={`chip ${v === o ? 'active' : ''}`} aria-pressed={v === o} onClick={() => setSetting(k, o)}>{l}</button>)}</>;
}

/** Tous les réglages de la liseuse : BD et mangas, ou livres en texte */
export function ReaderSettings({ book, vertical, large, shift, onShift, script, onScript, other, onOther, onClose }: {
  book: boolean;
  vertical: boolean;
  large: boolean;
  shift: boolean;
  onShift: (v: boolean) => void;
  script?: Script;
  onScript: (s: Script | undefined) => void;
  /** EPUB : peut aussi se lire de l'autre façon */
  other: boolean;
  onOther: () => void;
  onClose: () => void;
}) {
  const s = useSettings();
  const yes = tr("Oui");
  const no = tr("Non");
  return (
    <Sheet over onClose={onClose} label={tr("Réglages de lecture")}>
      <div className="sheet-title">{tr("Réglages de lecture")}</div>
      {other && (
        <Line label={tr("Ce fichier est")}>
          <button className={`chip ${!book ? 'active' : ''}`} onClick={() => book && onOther()}>{tr("Un manga ou une BD")}</button>
          <button className={`chip ${book ? 'active' : ''}`} onClick={() => !book && onOther()}>{tr("Un livre en texte")}</button>
        </Line>
      )}
      {book ? (
        <>
          <Line label={tr("Fond")}><Pick k="bookTheme" options={[['app', tr("Comme l'app")], ['light', tr("Clair")], ['sepia', tr("Sépia")], ['black', tr("Noir")]]} /></Line>
          <Line label={tr("Police")}><Pick k="bookFace" options={[['serif', tr("Avec empattements")], ['sans', tr("Sans empattements")]]} /></Line>
          <Line label={tr("Interligne")}><Pick k="bookLine" options={[[1.4, tr("Serré")], [1.65, tr("Normal")], [2, tr("Large")]]} /></Line>
        </>
      ) : (
        <>
          {!vertical && <Line label={tr("Taille")}><Pick k="readerFit" options={[['page', tr("Page entière")], ['width', tr("Toute la largeur")]]} /></Line>}
          {!vertical && <Line label={tr("Case par case")}><Pick k="readerPanels" options={[[false, no], [true, yes]]} /></Line>}
          {!vertical && large && !s.readerPanels && (
            <Line label={tr("Double page")}>
              <Pick k="readerDouble" options={[[false, no], [true, yes]]} />
              {s.readerDouble && <button className={`chip ${shift ? 'active' : ''}`} aria-pressed={shift} onClick={() => onShift(!shift)}>{tr("Décaler d'une page")}</button>}
            </Line>
          )}
          {vertical && <Line label={tr("Largeur")}><Pick k="readerWidth" options={[[50, '50 %'], [70, '70 %'], [85, '85 %'], [100, '100 %']]} /></Line>}
          {vertical && <Line label={tr("Espace entre les pages")}><Pick k="readerGap" options={[[false, no], [true, yes]]} /></Line>}
          {bubblesReady() && (
            <Line label={tr("Traduire les bulles depuis")}>
              {([[undefined, tr("Non")], ['ja', tr("Japonais")], ['zh', tr("Chinois")], ['ko', tr("Coréen")], ['latin', tr("Anglais et autres")]] as const).map(([k, l]) => (
                <button key={String(k)} className={`chip ${script === k ? 'active' : ''}`} aria-pressed={script === k} onClick={() => onScript(k)}>{l}</button>
              ))}
            </Line>
          )}
          <Line label={tr("Rogner les bords")}><Pick k="readerCrop" options={[[false, no], [true, yes]]} /></Line>
          <Line label={tr("Fond")}><Pick k="readerBg" options={[['black', tr("Noir")], ['gray', tr("Gris")], ['white', tr("Blanc")]]} /></Line>
          <Line label={tr("Couleurs")}><Pick k="readerFilter" options={[['none', tr("D'origine")], ['sepia', tr("Chaudes")], ['night', tr("Inversées")], ['gray', tr("Noir et blanc")]]} /></Line>
          {!vertical && <Line label={tr("Appui sur les côtés")}><Pick k="readerTaps" options={[['sides', tr("Selon le sens")], ['always', tr("Toujours page suivante")], ['off', tr("Aucun effet")]]} /></Line>}
          {!vertical && <Line label={tr("Animation des pages")}><Pick k="readerAnim" options={[[true, yes], [false, no]]} /></Line>}
        </>
      )}
      <Line label={tr("Luminosité")}><Pick k="readerDim" options={[[0, tr("Normale")], [25, '−25 %'], [45, '−45 %'], [65, '−65 %']]} /></Line>
      {Capacitor.isNativePlatform() && <Line label={tr("Touches de volume")}><Pick k="readerVolume" options={[[false, tr("Volume")], [true, tr("Tourner les pages")]]} /></Line>}
    </Sheet>
  );
}

/** Grille de toutes les pages */
export function PagesGrid({ info, page, rtl, onPick, onClose }: { info: ReaderInfo; page: number; rtl: boolean; onPick: (i: number) => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState<ReadonlySet<number>>(new Set());
  useEffect(() => {
    const b = box.current;
    if (!b) return;
    b.querySelector(`[data-n="${page}"]`)?.scrollIntoView({ block: 'center' });
    const io = new IntersectionObserver((es) => {
      const n = es.filter((e) => e.isIntersecting).map((e) => +(e.target as HTMLElement).dataset.n!);
      if (n.length) setSeen((s) => new Set([...s, ...n]));
    }, { rootMargin: '300px 0px' });
    b.querySelectorAll('[data-n]').forEach((x) => io.observe(x));
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Sheet over wide onClose={onClose} label={tr("Toutes les pages")}>
      <div className="sheet-title">{tr("Toutes les pages")}</div>
      <div ref={box} className="rd-grid" dir={rtl ? 'rtl' : 'ltr'}>
        {Array.from({ length: info.count }, (_, i) => (
          <button key={i} data-n={i} className={i === page ? 'on' : ''} onClick={() => onPick(i)} aria-label={tr("Page {0}", [i + 1])}>
            {seen.has(i) ? <Thumb info={info} index={i} /> : <span className="rd-thumb-ph" />}
            <b>{i + 1}</b>
          </button>
        ))}
      </div>
    </Sheet>
  );
}

export const ModeIcon = ({ mode }: { mode: 'ltr' | 'rtl' | 'vertical' }) => <Icon name={mode === 'ltr' ? 'arrow-right' : mode === 'rtl' ? 'arrow-left' : 'chevron-down'} size={17} />;
