/**
 * Livres et BD en un seul fichier (CBZ, CBR, CB7, EPUB, PDF) : ouverts sans tout charger en mémoire, morceau par morceau.
 * Les PDF sont dessinés par Android ; le reste est lu ici, d'où qu'il vienne (téléphone, partage réseau, catalogue).
 */
import { Capacitor } from '@capacitor/core';
import { inflateSync } from 'fflate';
import type { ReaderInfo } from '../direct/types';
import { httpBlob } from '../direct/http';
import { epubIsText } from '../reader/prefs';
import { Books } from '../plugins';
import { tr } from '../i18n';

export interface ByteSource { size: number; read: (offset: number, length: number) => Promise<Uint8Array> }
interface Entry { name: string; method: number; packed: number; at: number }

const IMAGE = /\.(jpe?g|png|webp|gif|avif|bmp)$/i;
const MIME: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', bmp: 'image/bmp', svg: 'image/svg+xml' };
const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

export const blobSource = (b: Blob): ByteSource => ({ size: b.size, read: async (o, n) => new Uint8Array(await b.slice(o, o + n).arrayBuffer()) });

function b64(data: string): Uint8Array {
  const bin = atob(data);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const text = (b: Uint8Array): string => new TextDecoder(b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : 'utf-8').decode(b);

/** Archive ZIP : la table des matières est à la fin, chaque fichier se lit ensuite séparément */
export async function openZip(src: ByteSource): Promise<{ names: string[]; data: (name: string) => Promise<Uint8Array> }> {
  const tail = Math.min(src.size, 65_557);
  const end = await src.read(src.size - tail, tail);
  let p = end.length - 22;
  while (p >= 0 && !(end[p] === 0x50 && end[p + 1] === 0x4b && end[p + 2] === 5 && end[p + 3] === 6)) p--;
  if (p < 0) throw new Error(tr("Archive illisible ou incomplète"));
  const v = new DataView(end.buffer, end.byteOffset, end.length);
  const dirSize = v.getUint32(p + 12, true);
  const dirAt = v.getUint32(p + 16, true);
  if (dirAt === 0xffffffff || dirAt + dirSize > src.size) throw new Error(tr("Archive illisible ou incomplète"));
  const dir = await src.read(dirAt, dirSize);
  const d = new DataView(dir.buffer, dir.byteOffset, dir.length);
  const files = new Map<string, Entry>();
  for (let i = 0; i + 46 <= dir.length && d.getUint32(i, true) === 0x02014b50; ) {
    const nameLen = d.getUint16(i + 28, true);
    const raw = dir.subarray(i + 46, i + 46 + nameLen);
    let name: string;
    try {
      name = new TextDecoder('utf-8', { fatal: true }).decode(raw);
    } catch {
      name = new TextDecoder('latin1').decode(raw);
    }
    if (d.getUint16(i + 8, true) & 1) throw new Error(tr("Archive protégée par un mot de passe"));
    if (!name.endsWith('/')) files.set(name, { name, method: d.getUint16(i + 10, true), packed: d.getUint32(i + 20, true), at: d.getUint32(i + 42, true) });
    i += 46 + nameLen + d.getUint16(i + 30, true) + d.getUint16(i + 32, true);
  }
  return {
    names: [...files.keys()],
    data: async (name) => {
      const e = files.get(name);
      if (!e) throw new Error(tr("{0} manque dans ce fichier", [name.split('/').pop()]));
      const guess = 30 + new TextEncoder().encode(name).length + 64;
      let b = await src.read(e.at, Math.min(guess + e.packed, src.size - e.at));
      const h = new DataView(b.buffer, b.byteOffset, b.length);
      const from = 30 + h.getUint16(26, true) + h.getUint16(28, true);
      if (from + e.packed > b.length) b = await src.read(e.at, from + e.packed);
      const body = b.subarray(from, from + e.packed);
      if (e.method === 0) return body;
      if (e.method === 8) return inflateSync(body);
      throw new Error(tr("Compression non prise en charge"));
    },
  };
}

/** Fichier entier : servi directement par Android quand c'est possible, sinon lu par morceaux */
async function wholeFile(src: ByteSource, uri: string, blob?: Blob): Promise<Blob> {
  if (blob) return blob;
  const direct = await fetch(Capacitor.convertFileSrc(uri)).then((r) => (r.ok ? r.blob() : null)).catch(() => null);
  if (direct?.size === src.size) return direct;
  const parts: BlobPart[] = [];
  for (let at = 0; at < src.size; at += 4e6) parts.push((await src.read(at, Math.min(4e6, src.size - at))) as BlobPart);
  return new Blob(parts);
}

/** Archive RAR (CBR) ou 7z (CB7). `whole` : tout sortir d'un coup, car un 7z relit tout depuis le début à chaque page. */
async function openArchive(file: Blob, whole: boolean): Promise<Zip> {
  const { Archive } = await import('libarchive.js');
  const bad = () => new Error(tr("Archive illisible, incomplète ou protégée par un mot de passe"));
  let stop: (e: Error) => void = () => {};
  const broken = new Promise<never>((_, no) => (stop = no));
  broken.catch(() => {});
  Archive.init({
    getWorker: () => {
      const w = new Worker(new URL('archive/worker-bundle.js', document.baseURI), { type: 'module' });
      w.addEventListener('error', () => stop(bad()));
      // Une erreur dans l'archive ne revient pas par le chemin normal
      w.addEventListener('messageerror', () => stop(bad()));
      return w;
    },
  });
  const timed = <T>(p: Promise<T>, ms: number) => Promise.race([p, broken, new Promise<never>((_, no) => window.setTimeout(() => no(bad()), ms))]);
  const ar = await timed(Archive.open(new File([file], 'livre')), 60_000);
  const files = new Map<string, { extract?: () => Promise<File> } | File>();
  try {
    if (whole && file.size < 150e6) await timed(ar.extractFiles(), 120_000);
    for (const f of (await timed(ar.getFilesArray(), 60_000)) as { file: File; path: string }[]) if (f.file?.name) files.set(f.path + f.file.name, f.file);
    // Une archive chiffrée se laisse souvent lister : la première page dit la vérité
    const first = [...files.values()][0];
    if (!first) throw bad();
    if (!(first instanceof Blob)) await timed(first.extract!(), 60_000);
  } catch {
    void ar.close();
    throw bad();
  }
  // Une page à la fois : le lecteur d'archives n'a qu'une position
  let turn: Promise<unknown> = Promise.resolve();
  return {
    names: [...files.keys()],
    // L'archive entière est en mémoire tant que le livre est ouvert
    close: () => void ar.close().catch(() => {}),
    data: (name) => {
      const f = files.get(name);
      if (!f) return Promise.reject(new Error(tr("{0} manque dans ce fichier", [name.split('/').pop()])));
      const p = turn.then(async () => new Uint8Array(await (f instanceof Blob ? f : await timed(f.extract!(), 60_000)).arrayBuffer()));
      turn = p.catch(() => {});
      return p;
    },
  };
}

/** Adresses locales d'images : les plus anciennes sont libérées (un tome fait vite plusieurs centaines de Mo) */
function imageUrls(load: (key: string) => Promise<Blob>, max = 60) {
  const urls = new Map<string, Promise<string>>();
  return (key: string): Promise<string> => {
    const hit = urls.get(key);
    if (hit) {
      urls.delete(key);
      urls.set(key, hit);
      return hit;
    }
    const p = load(key).then((b) => URL.createObjectURL(b));
    urls.set(key, p);
    p.catch(() => urls.delete(key));
    if (urls.size > max) {
      const [k, old] = urls.entries().next().value as [string, Promise<string>];
      urls.delete(k);
      // Laisse le temps à une image en cours d'affichage de se dessiner
      void old.then((u) => window.setTimeout(() => URL.revokeObjectURL(u), 20_000)).catch(() => {});
    }
    return p;
  };
}

type Zip = Awaited<ReturnType<typeof openZip>> & { close?: () => void };
const asBlob = async (zip: Zip, name: string): Promise<Blob> => new Blob([(await zip.data(name)) as BlobPart], { type: MIME[name.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream' });

async function comic(zip: Zip): Promise<ReaderInfo> {
  const pages = zip.names.filter((n) => IMAGE.test(n) && !/(^|\/)(__MACOSX|\.)/.test(n)).sort(natural.compare);
  if (!pages.length) throw new Error(tr("Aucune page dans ce tome"));
  const meta = zip.names.find((n) => /(^|\/)ComicInfo\.xml$/i.test(n));
  const manga = meta ? /<Manga>\s*([^<]*?)\s*<\/Manga>/i.exec(await zip.data(meta).then(text, () => ''))?.[1] : undefined;
  const url = imageUrls((n) => asBlob(zip, n));
  return { count: pages.length, start: 0, close: zip.close, pageUrl: () => '', resolveUrl: (i) => url(pages[i]), direction: /RightToLeft/i.test(manga ?? '') ? 'rtl' : /^no$/i.test(manga ?? '') ? 'ltr' : undefined };
}

/** Chemin d'un fichier cité par un autre à l'intérieur de l'archive */
export function inside(from: string, href: string): string {
  try {
    return decodeURIComponent(new URL(href, `http://x/${from.split('/').map(encodeURIComponent).join('/')}`).pathname.slice(1));
  } catch {
    return href;
  }
}

async function epub(zip: Zip): Promise<ReaderInfo> {
  const xml = async (n: string) => new DOMParser().parseFromString(text(await zip.data(n)), 'text/xml');
  if (zip.names.includes('META-INF/encryption.xml') && zip.names.some((n) => /rights\.xml$|license\.lcpl$/i.test(n))) throw new Error(tr("Livre protégé (DRM) : il ne s'ouvre que dans l'appli de la librairie"));
  const opfName = (await xml('META-INF/container.xml')).getElementsByTagNameNS('*', 'rootfile')[0]?.getAttribute('full-path') ?? zip.names.find((n) => /\.opf$/i.test(n));
  if (!opfName) throw new Error(tr("Ce livre ne contient aucun chapitre lisible"));
  const opf = await xml(opfName);
  const items = new Map([...opf.getElementsByTagNameNS('*', 'item')].map((i) => [i.getAttribute('id'), inside(opfName, i.getAttribute('href') ?? '')]));
  const spine = opf.getElementsByTagNameNS('*', 'spine')[0];
  const order = [...opf.getElementsByTagNameNS('*', 'itemref')].map((r) => items.get(r.getAttribute('idref'))).filter((n): n is string => !!n && zip.names.includes(n));
  if (!order.length) throw new Error(tr("Ce livre ne contient aucun chapitre lisible"));
  const url = imageUrls((n) => asBlob(zip, n), 200);
  const page = async (i: number) => text(await zip.data(order[i]));
  const image = /(<(?:img|image)\b[^>]*?(?:src|xlink:href|href)=)(["'])([^"']+)\2/gi;
  const common = { count: order.length, start: 0, pageUrl: () => '' };
  const asText: ReaderInfo = {
    ...common,
    book: async (i) => {
      const html = await page(i);
      const map = new Map<string, string>();
      for (const m of html.matchAll(image)) if (!/^(data|https?):/i.test(m[3])) map.set(m[3], await url(inside(order[i], m[3].replace(/&amp;/g, '&'))).catch(() => ''));
      return { html: html.replace(image, (all, a: string, q: string, u: string) => (map.get(u) ? `${a}${q}${map.get(u)}${q}` : all)), base: 'https://book.invalid/' };
    },
  };
  const asImages: ReaderInfo = {
    ...common,
    direction: spine?.getAttribute('page-progression-direction') === 'rtl' ? 'rtl' : undefined,
    resolveUrl: async (i) => {
      const m = new RegExp(image.source, 'i').exec(await page(i));
      if (!m) throw new Error(tr("Pas d'image dans cette page"));
      return url(inside(order[i], m[3].replace(/&amp;/g, '&')));
    },
  };
  const n = order.length;
  const some = [...new Set([0, 1, 2, Math.floor(n / 3), Math.floor(n / 2), Math.floor(n * 0.7)])].filter((x) => x < n);
  return epubIsText(await Promise.all(some.map((i) => page(i).catch(() => '')))) ? { ...asText, other: asImages } : { ...asImages, other: asText };
}

async function pdf(uri: string): Promise<ReaderInfo> {
  const { count } = await Books.pdfOpen({ uri }).catch((e: Error) => {
    throw new Error(/password|security/i.test(e.message) ? tr("PDF protégé par un mot de passe") : tr("PDF illisible"));
  });
  const width = Math.min(2400, Math.round(Math.max(window.screen.width, window.screen.height) * (window.devicePixelRatio || 1)));
  const shot = (i: number, w: number) => Books.pdfPage({ uri, page: i, width: w }).then((r) => new Blob([b64(r.data) as BlobPart], { type: 'image/jpeg' }));
  const url = imageUrls((k) => shot(+k, width), 30);
  return { count, start: 0, pageUrl: () => '', resolveUrl: (i) => url(String(i)) };
}

/** Ce qu'on ouvre : fichier déjà là (Blob, content://) ou adresse à télécharger d'abord */
export interface BookOrigin { blob?: Blob; uri?: string; url?: string; headers?: Record<string, string>; /** Nom, pour reconnaître une copie déjà faite */ key: string }

/** Ouvre un livre en un seul fichier ; le format est reconnu à son contenu, pas à son nom */
export async function openBook(o: BookOrigin): Promise<ReaderInfo> {
  let src: ByteSource;
  let uri = '';
  if (Capacitor.isNativePlatform() && !o.blob) {
    const f = o.uri ? await Books.prepare({ uri: o.uri }) : await Books.fetch({ url: o.url!, headers: o.headers ?? {}, key: o.key });
    uri = f.uri;
    src = { size: f.size, read: async (offset, length) => b64((await Books.read({ uri, offset, length })).data) };
  } else src = blobSource(o.blob ?? (await httpBlob(o.url!, { headers: o.headers, timeoutMs: 120_000 })));
  const head = await src.read(0, Math.min(8, src.size));
  const magic = String.fromCharCode(...head);
  if (magic.startsWith('%PDF')) {
    if (!uri) throw new Error(tr("Les PDF s'ouvrent dans l'application Android"));
    return pdf(uri);
  }
  if (magic.startsWith('Rar!') || magic.startsWith('7z')) return comic(await openArchive(await wholeFile(src, uri, o.blob), magic.startsWith('7z')));
  if (!magic.startsWith('PK')) throw new Error(tr("Format de livre non reconnu"));
  const zip = await openZip(src);
  return zip.names.includes('META-INF/container.xml') ? epub(zip) : comic(zip);
}
