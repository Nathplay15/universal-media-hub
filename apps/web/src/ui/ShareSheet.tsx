import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import type { MediaItem } from '@umh/types';
import { createStore, useStore } from '../lib/store';
import { Sheet } from './Sheet';
import { Icon } from './icons';
import { toast } from './toast';
import { HomeWidget } from '../plugins';
import { tr } from '../i18n';

const shareStore = createStore<MediaItem | null>('umh_share_tmp', null, false);
shareStore.set(null);

export function showShare(it: MediaItem): void {
  shareStore.set(it);
}

/** Lien public vers la fiche du titre (TMDB, sinon IMDb) : jamais l'adresse du serveur personnel */
export function shareLink(it: MediaItem): string | undefined {
  const tmdb = it.extra?.tmdbId as string | undefined;
  const imdb = it.extra?.imdbId as string | undefined;
  if (tmdb && (it.type === 'movie' || it.type === 'show')) return `https://www.themoviedb.org/${it.type === 'movie' ? 'movie' : 'tv'}/${tmdb}`;
  if (imdb && /^tt\d+$/.test(imdb)) return `https://www.imdb.com/title/${imdb}/`;
  return undefined;
}

export function canShare(it: MediaItem): boolean {
  return ['movie', 'show', 'episode', 'album', 'artist', 'track', 'book', 'podcast'].includes(it.type);
}

function shareText(it: MediaItem): string {
  const name = it.type === 'episode' && it.seriesTitle ? `${it.seriesTitle} · ${it.title}` : it.type === 'track' || it.type === 'album' ? [it.title, it.artist].filter(Boolean).join(' · ') : it.title;
  const head = it.year ? `${name} (${it.year})` : name;
  const link = shareLink(it);
  return link ? `${head}\n${link}` : head;
}

export function ShareSheetHost() {
  const it = useStore(shareStore);
  const link = it ? shareLink(it) : undefined;
  const [svg, setSvg] = useState('');
  useEffect(() => {
    let off = false;
    setSvg('');
    if (link)
      void import('qrcode-generator').then(({ default: qrcode }) => {
        const qr = qrcode(0, 'M');
        qr.addData(link);
        qr.make();
        if (!off) setSvg(qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true }));
      });
    return () => {
      off = true;
    };
  }, [link]);
  if (!it) return null;
  const close = () => shareStore.set(null);
  const text = shareText(it);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast(tr("Copié"), 'ok');
    } catch {
      toast(tr("Impossible de copier"), 'err');
    }
  };
  const send = async () => {
    try {
      if (Capacitor.isNativePlatform()) await HomeWidget.share({ text, title: it.title });
      else if (navigator.share) await navigator.share({ text, title: it.title });
      else return copy();
    } catch {
      await copy();
    }
  };
  return (
    <Sheet onClose={close} label={tr("Partager")}>
      <div className="sheet-title">{tr("Partager « {0} »", [it.type === 'episode' && it.seriesTitle ? it.seriesTitle : it.title])}</div>
      {svg ? (
        <div className="share-qr">
          <div className="qr" dangerouslySetInnerHTML={{ __html: svg }} />
          <p className="muted">{tr("À scanner avec l'appareil photo d'un ami")}</p>
        </div>
      ) : (
        <p className="muted" style={{ margin: '0 20px 12px', fontSize: '.86rem' }}>{tr("Pas de fiche publique connue pour ce titre : seul son nom sera partagé.")}</p>
      )}
      <div className="share-text">{text}</div>
      <div className="share-actions">
        <button className="btn btn-accent" onClick={() => void send()}><Icon name="share" size={18} /> {tr("Partager…")}</button>
        <button className="btn btn-soft" onClick={() => void copy()}><Icon name="copy" size={18} /> {tr("Copier")}</button>
      </div>
      <p className="muted" style={{ margin: '4px 20px 14px', fontSize: '.78rem' }}>{tr("Seul un lien public (TMDB ou IMDb) est partagé, jamais l'adresse de ton serveur.")}</p>
    </Sheet>
  );
}
