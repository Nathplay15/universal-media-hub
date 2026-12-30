import { httpText } from '../direct/http';
import { lang } from '../i18n';
import { phoneGamesStore, type PhoneGame } from './phoneGames';
import { settingsStore } from './store';

/** Jaquettes des jeux du téléphone : images publiques de libretro, rangées par console et par nom de jeu */
const BASE = 'https://thumbnails.libretro.com';
const SYSTEMS: Record<string, string> = {
  nes: 'Nintendo - Nintendo Entertainment System', fds: 'Nintendo - Family Computer Disk System', snes: 'Nintendo - Super Nintendo Entertainment System', n64: 'Nintendo - Nintendo 64',
  gb: 'Nintendo - Game Boy', gbc: 'Nintendo - Game Boy Color', gba: 'Nintendo - Game Boy Advance', nds: 'Nintendo - Nintendo DS', virtualboy: 'Nintendo - Virtual Boy',
  sms: 'Sega - Master System - Mark III', genesis: 'Sega - Mega Drive - Genesis', segacd: 'Sega - Mega-CD - Sega CD', sega32: 'Sega - 32X', saturn: 'Sega - Saturn', gamegear: 'Sega - Game Gear',
  psx: 'Sony - PlayStation', tg16: 'NEC - PC Engine - TurboGrafx 16', 'pc-fx': 'NEC - PC-FX', 'neo-geo-pocket-color': 'SNK - Neo Geo Pocket Color', 'wonderswan-color': 'Bandai - WonderSwan Color',
  atari2600: 'Atari - 2600', atari5200: 'Atari - 5200', atari7800: 'Atari - 7800', lynx: 'Atari - Lynx', jaguar: 'Atari - Jaguar', colecovision: 'Coleco - ColecoVision', '3do': 'The 3DO Company - 3DO',
  amiga: 'Commodore - Amiga', c64: 'Commodore - 64',
};
const REGIONS = ['France', 'Europe', 'World', 'USA', 'Japan'];
const order = () => (lang.startsWith('fr') ? REGIONS : lang.startsWith('en') ? ['USA', 'World', 'Europe', 'Japan'] : ['Europe', 'World', 'USA', 'Japan']);

const base = (file: string) => file.replace(/\.[a-z0-9]{1,4}$/i, '');
/** « The Legend of Zelda » et « Legend of Zelda, The (USA) » : même texte */
export function artKey(name: string): string {
  const t = name.replace(/[([].*$/, '').replace(/_/g, ' ').trim().replace(/^(.*), (the|le|la|les|a|an)\b(.*)$/i, '$2 $1$3');
  return t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, 'and').replace(/^(the|le|la|les|a|an) /, '').replace(/[^\p{L}\p{N}]+/gu, '');
}
const urlOf = (slug: string, name: string) => `${BASE}/${encodeURIComponent(SYSTEMS[slug])}/Named_Boxarts/${encodeURIComponent(name.replace(/[&*/:`<>?\\|"]/g, '_'))}.png`;

/** Le nom le plus proche dans la liste des images : même titre, région de la personne d'abord, jamais un prototype s'il y a mieux */
export function bestArt(file: string, names: string[]): string | undefined {
  const want = base(file);
  if (names.includes(want)) return want;
  const key = artKey(want);
  if (!key) return undefined;
  const mark = (n: string) => {
    const r = order().findIndex((x) => n.includes(x));
    return (r < 0 ? 9 : r) + (/\((beta|proto|demo|sample|unl|pirate)/i.test(n) ? 50 : 0) + n.length / 1000;
  };
  return names.filter((n) => artKey(n) === key).sort((a, b) => mark(a) - mark(b))[0];
}

const lists = new Map<string, Promise<string[]>>();
function names(slug: string): Promise<string[]> {
  let p = lists.get(slug);
  if (!p) {
    p = httpText(`${BASE}/${encodeURIComponent(SYSTEMS[slug])}/Named_Boxarts/`, { timeoutMs: 30000 }).then((r) =>
      r.ok ? [...r.text.matchAll(/href="([^"]+)\.png"/gi)].map((m) => { try { return decodeURIComponent(m[1].replace(/&amp;/g, '&')).split('/').pop()!; } catch { return ''; } }).filter(Boolean) : [],
    ).catch(() => []);
    lists.set(slug, p);
  }
  return p;
}
const exists = (url: string) => new Promise<boolean>((ok) => {
  const i = new Image();
  const t = window.setTimeout(() => ok(false), 15000);
  i.onload = () => { window.clearTimeout(t); ok(i.naturalWidth > 8); };
  i.onerror = () => { window.clearTimeout(t); ok(false); };
  i.src = url;
});

async function find(g: PhoneGame): Promise<string> {
  const known = bestArt(g.name, await names(g.slug));
  const plain = base(g.name).replace(/[([].*$/, '').replace(/_/g, ' ').trim();
  // Liste illisible : le nom exact, puis le titre avec chaque région
  for (const n of known ? [known] : [base(g.name), ...order().map((r) => `${plain} (${r})`), `${plain} (USA, Europe)`]) {
    const u = urlOf(g.slug, n);
    if (await exists(u)) return u;
  }
  return '';
}

let busy = false;
const AGAIN = 2 * 864e5;
/** Cherche les jaquettes manquantes, une par une ; un jeu introuvable est réessayé deux jours plus tard */
export async function findArts(): Promise<void> {
  if (busy || !settingsStore.get().gameArt || !navigator.onLine) return;
  busy = true;
  try {
    // Liste relue à chaque tour : des jeux peuvent être ajoutés pendant la recherche
    for (;;) {
      const g = phoneGamesStore.get().find((x) => !x.art && SYSTEMS[x.slug] && Date.now() - (x.artAt ?? 0) > AGAIN);
      if (!g) return;
      const art = await find(g);
      if (!settingsStore.get().gameArt || !navigator.onLine) return;
      phoneGamesStore.set((l) => l.map((x) => (x.id === g.id ? { ...x, art: art || undefined, artAt: Date.now() } : x)));
    }
  } finally {
    busy = false;
  }
}
