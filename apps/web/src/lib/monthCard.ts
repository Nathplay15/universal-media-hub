/** Bilan du mois : les chiffres, et l'image à partager */
import type { HistoryEntry, StatKind } from './store';
import { canvasImage } from './posterColor';
import { locale, tr } from '../i18n';

export interface Month { from: Date; secs: number; byKind: Record<StatKind, number>; active: number; movies: number; episodes: number; tracks: number; show?: string; artist?: string; posters: string[] }

type Daily = Record<string, Partial<Record<StatKind, number>>>;
export function monthOf(daily: Daily, history: Record<string, HistoryEntry>, year: number, month: number): Month {
  const from = new Date(year, month, 1);
  const pre = `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, '0')}`;
  const byKind: Record<StatKind, number> = { video: 0, music: 0, spoken: 0 };
  let active = 0;
  for (const [day, v] of Object.entries(daily)) {
    if (!day.startsWith(pre)) continue;
    const t = (v.video ?? 0) + (v.music ?? 0) + (v.spoken ?? 0);
    if (t) active++;
    for (const k of Object.keys(byKind) as StatKind[]) byKind[k] += v[k] ?? 0;
  }
  // L'historique garde la dernière lecture de chaque titre : ce qui a été relancé depuis compte dans le mois suivant
  const mine = Object.values(history).filter((e) => {
    const d = new Date(e.updatedAt);
    return d.getFullYear() === from.getFullYear() && d.getMonth() === from.getMonth();
  });
  const top = (list: (string | undefined)[]) => {
    const n = new Map<string, number>();
    for (const x of list) if (x) n.set(x, (n.get(x) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1])[0]?.[0];
  };
  const seen = mine.filter((e) => e.watched);
  const eps = seen.filter((e) => e.item.type === 'episode');
  const tracks = mine.filter((e) => e.item.type === 'track');
  const posters = [...new Set([...seen].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).filter((e) => e.item.type === 'movie').map((e) => e.item.poster).filter((x): x is string => !!x))].slice(0, 6);
  return { from, secs: byKind.video + byKind.music + byKind.spoken, byKind, active, movies: seen.filter((e) => e.item.type === 'movie').length, episodes: eps.length, tracks: tracks.length, show: top(eps.map((e) => e.item.seriesTitle)), artist: top(tracks.map((e) => e.item.artist)), posters };
}

export const monthName = (d: Date): string => d.toLocaleDateString(locale, { month: 'long', year: 'numeric' });

/** Image 1080 × 1350, faite sur l'appareil */
export async function drawMonth(m: Month, hours: (s: number) => string): Promise<HTMLCanvasElement> {
  const W = 1080;
  const H = 1350;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#7c5cff';
  g.fillStyle = '#0d0b16';
  g.fillRect(0, 0, W, H);
  const glow = (x: number, y: number, color: string) => {
    const r = g.createRadialGradient(x, y, 0, x, y, 820);
    r.addColorStop(0, color);
    r.addColorStop(1, 'rgba(13,11,22,0)');
    g.globalAlpha = 0.55;
    g.fillStyle = r;
    g.fillRect(0, 0, W, H);
    g.globalAlpha = 1;
  };
  glow(0, 0, accent);
  glow(W, H, '#ff4fa3');
  const font = getComputedStyle(document.body).fontFamily || 'sans-serif';
  const text = (t: string, x: number, y: number, size: number, weight = 700, color = '#fff', max = W - x - 70) => {
    let s = size;
    do g.font = `${weight} ${s}px ${font}`; while (g.measureText(t).width > max && (s -= 2) > 20);
    // Titre trop long même en petit : coupé
    while (g.measureText(t).width > max && t.length > 4) t = `${t.slice(0, -2).trimEnd()}…`;
    g.fillStyle = color;
    g.fillText(t, x, y);
  };
  const dim = 'rgba(255,255,255,.72)';
  text(monthName(m.from).toUpperCase(), 70, 120, 38, 800, dim);
  text(hours(m.secs), 66, 270, 150, 900);
  text(m.active > 1 ? tr("à regarder et écouter, sur {0} jours", [m.active]) : tr("à regarder et écouter"), 70, 330, 36, 600, dim);
  const boxes: [string, string][] = ([[m.movies, tr("films")], [m.episodes, tr("épisodes")], [m.tracks, tr("titres écoutés")]] as [number, string][]).map(([n, l]) => [String(n), l]);
  boxes.forEach(([n, l], i) => {
    const x = 70 + i * 320;
    g.fillStyle = 'rgba(0,0,0,.3)';
    g.beginPath();
    g.roundRect(x, 390, 300, 170, 32);
    g.fill();
    text(n, x + 28, 475, 68, 900, '#fff', 244);
    text(l, x + 28, 525, 30, 600, dim, 244);
  });
  const imgs = (await Promise.all(m.posters.map(canvasImage))).filter((x): x is HTMLImageElement => !!x);
  let y = 620;
  if (imgs.length) {
    const n = Math.min(imgs.length, 6);
    const w = n > 3 ? 940 / n - 14 : 230;
    imgs.slice(0, n).forEach((im, i) => {
      const x = 70 + i * (w + 16);
      const h = w * 1.5;
      g.save();
      g.beginPath();
      g.roundRect(x, y, w, h, 20);
      g.clip();
      const k = Math.max(w / im.width, h / im.height);
      g.drawImage(im, x + (w - im.width * k) / 2, y + (h - im.height * k) / 2, im.width * k, im.height * k);
      g.restore();
    });
    y += w * 1.5 + 80;
  } else y += 40;
  for (const [k, v] of [[tr("Ma série du mois"), m.show], [tr("Mon artiste du mois"), m.artist]] as const) {
    if (!v) continue;
    text(k, 70, y, 32, 600, dim);
    text(v, 70, y + 62, 58, 850);
    y += 140;
  }
  text('MediaHub', 70, H - 70, 36, 800, dim);
  return c;
}
