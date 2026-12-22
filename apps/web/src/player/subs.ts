import { httpText } from '../direct/http';
import { tr } from '../i18n';

export interface Cue {
  start: number;
  end: number;
  text: string;
  /** Langue de la traduction déjà faite */
  tr?: string;
}

/** "01:02:03,456" | "02:03.456" | "0:01:02.34" → secondes */
export function parseTime(s: string): number {
  const m = s.trim().replace(',', '.').match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?$/);
  if (!m) return NaN;
  const [, h, mi, se, frac] = m;
  const f = frac ? parseInt(frac.padEnd(3, '0'), 10) / 1000 : 0;
  return (h ? parseInt(h, 10) * 3600 : 0) + parseInt(mi, 10) * 60 + parseInt(se, 10) + f;
}

function cleanText(t: string): string {
  return t
    .replace(/\{\\[^}]*\}/g, '')
    .replace(/\\N/gi, '\n')
    .replace(/\\h/g, ' ')
    .replace(/<(?!\/?(b|i|u)>)[^>]+>/gi, '')
    .trim();
}

/** SRT et WebVTT */
export function parseSrtVtt(input: string): Cue[] {
  const blocks = input.replace(/\r/g, '').replace(/^\uFEFF/, '').split(/\n{2,}/);
  const out: Cue[] = [];
  for (const b of blocks) {
    const lines = b.split('\n');
    const i = lines.findIndex((l) => l.includes('-->'));
    if (i < 0) continue;
    const [a, z] = lines[i].split('-->');
    const start = parseTime(a);
    const end = parseTime(z.trim().split(/\s+/)[0]);
    if (!isFinite(start) || !isFinite(end)) continue;
    const text = cleanText(lines.slice(i + 1).join('\n'));
    if (text) out.push({ start, end, text });
  }
  return out;
}

/** Advanced SubStation Alpha (.ass / .ssa) */
export function parseAss(input: string): Cue[] {
  const lines = input.replace(/\r/g, '').split('\n');
  let inEvents = false;
  let format: string[] = ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text'];
  const out: Cue[] = [];
  for (const line of lines) {
    if (/^\s*\[events\]/i.test(line)) {
      inEvents = true;
      continue;
    }
    if (/^\s*\[/.test(line)) {
      inEvents = false;
      continue;
    }
    if (!inEvents) continue;
    if (/^\s*format:/i.test(line)) {
      format = line.replace(/^\s*format:\s*/i, '').split(',').map((x) => x.trim().toLowerCase());
      continue;
    }
    if (!/^\s*dialogue:/i.test(line)) continue;
    const parts = line.replace(/^\s*dialogue:\s*/i, '').split(',');
    const textIdx = format.indexOf('text');
    const get = (k: string) => parts[format.indexOf(k)]?.trim() ?? '';
    const start = parseTime(get('start'));
    const end = parseTime(get('end'));
    const text = cleanText(parts.slice(textIdx).join(','));
    if (isFinite(start) && isFinite(end) && text) out.push({ start, end, text });
  }
  return out.sort((a, b) => a.start - b.start);
}

export function parseSubtitles(text: string, format?: string): Cue[] {
  if (format === 'ass' || format === 'ssa' || /^\s*\[Script Info\]/i.test(text)) return parseAss(text);
  return parseSrtVtt(text);
}

const cache = new Map<string, Cue[]>();

export async function loadCues(url: string, format?: string): Promise<Cue[]> {
  const c = cache.get(url);
  if (c) return c;
  let text: string;
  if (url.startsWith('blob:') || url.startsWith('data:')) text = await (await fetch(url)).text();
  else {
    // Jellyfin / Plex extraient les sous-titres intégrés en lisant tout le fichier : sur un gros MKV ça prend
    // facilement plus de 20 s. On patiente longtemps et on réessaie une fois avant d'abandonner.
    let r: Awaited<ReturnType<typeof httpText>> | null = null;
    for (let attempt = 0; attempt < 2 && !r; attempt++) {
      try {
        r = await httpText(url, { timeoutMs: 120000 });
      } catch (e) {
        if (attempt === 1) throw new Error(tr("Les sous-titres ne sont pas encore prêts : le serveur met du temps à les extraire du fichier. Réessaie dans un instant."), { cause: e });
      }
    }
    if (!r) throw new Error(tr("Sous-titres indisponibles"));
    if (!r.ok) throw new Error(tr("Sous-titres indisponibles (HTTP {0})", [r.status]));
    text = r.text;
  }
  const cues = parseSubtitles(text, format);
  cache.set(url, cues);
  return cues;
}

/** Remplace la piste affichée par une nouvelle piste construite à partir des cues (avec décalage). */
export function applyCues(video: HTMLVideoElement, cues: Cue[] | null, delay: number, bottom: number): void {
  for (let i = 0; i < video.textTracks.length; i++) video.textTracks[i].mode = 'disabled';
  if (!cues) return;
  const track = video.addTextTrack('subtitles', 'MediaHub', 'fr');
  for (const c of cues) {
    const s = c.start + delay;
    const e = c.end + delay;
    if (e <= 0) continue;
    try {
      const cue = new VTTCue(Math.max(0, s), e, c.text);
      cue.snapToLines = false;
      cue.line = 100 - bottom;
      cue.align = 'center';
      cue.lineAlign = 'end';
      track.addCue(cue);
    } catch {
      /* cue invalide */
    }
  }
  track.mode = 'showing';
}
