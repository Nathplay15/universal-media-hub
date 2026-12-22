import { useEffect, useRef, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { homeRows } from '../direct/engine';
import { useImageSrc } from '../lib/nativeImage';
import { useSettings } from '../lib/store';
import { audioStore } from '../player/audioStore';
import { locale, tr } from '../i18n';
import { weatherFor, weatherIcon, type Weather } from '../lib/weather';

/**
 * Économiseur d'écran de la TV : après quelques minutes sans toucher la télécommande (et sans vidéo en cours),
 * les images de tes bibliothèques défilent lentement avec l'heure. N'importe quelle touche le ferme
 * sans déclencher d'action derrière.
 */
let pool: { at: number; items: MediaItem[] } | null = null;
async function loadPool(): Promise<MediaItem[]> {
  if (pool && Date.now() - pool.at < 30 * 60_000) return pool.items;
  const rows = await homeRows().catch(() => []);
  const seen = new Set<string>();
  const items: MediaItem[] = [];
  for (const r of rows) for (const it of r.items) if (it.backdrop && !seen.has(it.id) && it.type !== 'episode') { seen.add(it.id); items.push(it); }
  // Ordre mélangé pour ne pas toujours revoir les mêmes
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  pool = { at: Date.now(), items: items.slice(0, 40) };
  return pool.items;
}

export function ScreensaverHost() {
  const s = useSettings();
  const [on, setOn] = useState(false);
  const last = useRef(Date.now());
  const minutes = s.screensaverMin;
  useEffect(() => {
    if (!minutes || !document.documentElement.classList.contains('tv')) return;
    const bump = () => (last.current = Date.now());
    const evs = ['keydown', 'pointerdown', 'pointermove', 'wheel', 'umh-activity'];
    evs.forEach((e) => window.addEventListener(e, bump, { passive: true, capture: true }));
    const id = window.setInterval(() => {
      // Pas pendant une vidéo (même en pause : l'image reste celle du film)
      if (document.querySelector('.player') || document.hidden) return bump();
      if (Date.now() - last.current >= minutes * 60_000) setOn(true);
    }, 15_000);
    return () => {
      window.clearInterval(id);
      evs.forEach((e) => window.removeEventListener(e, bump, { capture: true }));
    };
  }, [minutes]);
  if (!on) return null;
  return <Screensaver onClose={() => { last.current = Date.now(); setOn(false); }} />;
}

function Screensaver({ onClose }: { onClose: () => void }) {
  const [items, setItems] = useState<MediaItem[]>([]);
  const [i, setI] = useState(0);
  const [now, setNow] = useState(() => new Date());
  const { weatherCity } = useSettings();
  const [weather, setWeather] = useState<Weather | null>(null);
  useEffect(() => {
    if (!weatherCity) return;
    const load = () => void weatherFor(weatherCity).then(setWeather).catch(() => {});
    load();
    const t = window.setInterval(load, 30 * 60_000);
    return () => window.clearInterval(t);
  }, [weatherCity]);
  useEffect(() => {
    void loadPool().then(setItems);
    const close = (e: Event) => {
      // La touche qui réveille la TV ne fait rien d'autre
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', close, { capture: true });
    window.addEventListener('pointerdown', close, { capture: true });
    window.addEventListener('umh-activity', onClose);
    const clock = window.setInterval(() => setNow(new Date()), 15_000);
    return () => {
      window.removeEventListener('keydown', close, { capture: true });
      window.removeEventListener('pointerdown', close, { capture: true });
      window.removeEventListener('umh-activity', onClose);
      window.clearInterval(clock);
    };
  }, [onClose]);
  useEffect(() => {
    if (items.length < 2) return;
    const t = window.setInterval(() => setI((x) => (x + 1) % items.length), 14_000);
    return () => window.clearInterval(t);
  }, [items.length]);
  const it = items[i];
  const a = audioStore.get();
  const song = a.playing ? a.queue[a.index] : undefined;
  return (
    <div className="saver" role="dialog" aria-label={tr("Économiseur d'écran")}>
      {it && <SaverSlide key={it.id + i} item={it} />}
      <div className="saver-clock">
        <b>{now.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}</b>
        <span>{now.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
        {weather && (
          <span className="saver-weather">
            {weatherIcon(weather.code, now.getHours() < 7 || now.getHours() >= 20)} {weather.temp}° · {weather.place}
          </span>
        )}
      </div>
      {it && (
        <div className="saver-title">
          <b>{it.title}</b>
          {it.year ? <span>{it.year}</span> : null}
        </div>
      )}
      {song && <div className="saver-song">♪ {song.title}{song.artist ? ` · ${song.artist}` : ''}</div>}
    </div>
  );
}

function SaverSlide({ item }: { item: MediaItem }) {
  const src = useImageSrc(item.backdrop);
  const [ready, setReady] = useState(false);
  return src ? <img className={`saver-img ${ready ? 'in' : ''}`} src={src} alt="" onLoad={() => setReady(true)} /> : null;
}
