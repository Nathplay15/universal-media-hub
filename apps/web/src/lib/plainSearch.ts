import type { MediaItem } from '@umh/types';

/**
 * Recherche en langage simple : « film d'action de moins de 2 h des années 90 », « comédie non vue »,
 * « 90s action movie under 2 hours »… Tout est compris sur l'appareil, rien n'est envoyé.
 */
export interface PlainQuery {
  type?: 'movie' | 'show';
  /** Clés de GENRES */
  genres: string[];
  maxMin?: number;
  minMin?: number;
  from?: number;
  to?: number;
  watched?: boolean;
  minRating?: number;
  sort?: 'dateAdded' | 'rating';
  random?: boolean;
}

/** Genres reconnus : mots tapés et noms utilisés par les serveurs (sans accents, en minuscules) */
export const GENRES: Record<string, RegExp> = {
  action: /\b(action|accion|acao|azione)\b|动作|動作/,
  adventure: /\b(aventures?|adventure|aventuras?|abenteuer|avventura)\b|冒险|冒險/,
  animation: /\b(animations?|animacion|animacao|animazione|dessins? animes?|cartoons?|zeichentrick)\b|动画|動畫/,
  anime: /\b(animes?|mangas?)\b|动漫|動漫/,
  comedy: /\b(comedies?|comedy|comedia|komodien?|commedia|dr[o]les?|funny|marrant|humour|humor)\b|喜剧|喜劇/,
  crime: /\b(crimes?|criminal|policiers?|polars?|krimi|crimen|poliziesco|gangsters?)\b|犯罪/,
  documentary: /\b(documentaires?|documentary|documentaries|docs?|documental(es)?|documentarios?|dokumentation|dokumentarfilme?|documentari[o]?)\b|纪录|紀錄/,
  drama: /\b(drames?|dramas?|dramatiques?|drammatico|drammi)\b|剧情|劇情/,
  family: /\b(familial(e|es)?|famille|family|familia|familie|famiglia|enfants?|kids?|kinder|ninos|bambini)\b|家庭/,
  fantasy: /\b(fantastiques?|fantasy|fantasia|fantastico)\b|奇幻/,
  history: /\b(histoire|historiques?|history|historical|historia|historico|geschichte|storico|storia)\b|历史|歷史/,
  horror: /\b(horreur|horror|epouvante|terror|scary|peur)\b|恐怖/,
  music: /\b(musique|musical|musicales?|music|musica|musik)\b|音乐|音樂/,
  mystery: /\b(mysteres?|mystery|misterio|misterios|mistero)\b|悬疑|懸疑/,
  romance: /\b(romances?|romantiques?|romantic|romantico|amour|love|liebes(film)?|romantik|sentimentale)\b|爱情|愛情/,
  scifi: /\b(science[ -]?fiction|sci[ -]?fi|sf|ciencia[ -]?ficcion|ficcao[ -]?cientifica|fantascienza)\b|科幻/,
  thriller: /\b(thrillers?|suspense|suspenso)\b|惊悚|驚悚/,
  war: /\b(guerres?|war|guerra|krieg(sfilm)?)\b|战争|戰爭/,
  western: /\b(westerns?|cow-?boys?)\b|西部/,
};

const fold = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim();

const WORDS: Record<string, number> = { une: 1, un: 1, one: 1, an: 1, una: 1, um: 1, uma: 1, eine: 1, deux: 2, two: 2, dos: 2, dois: 2, duas: 2, zwei: 2, due: 2, trois: 3, three: 3, tres: 3, drei: 3, tre: 3 };
const TENS: Record<string, number> = { vingt: 20, trente: 30, quarante: 40, cinquante: 50, soixante: 60, 'soixante-dix': 70, 'quatre-vingt': 80, 'quatre-vingts': 80, 'quatre-vingt-dix': 90, seventies: 70, eighties: 80, nineties: 90, sixties: 60, fifties: 50 };

/** « 2 h », « 1h30 », « 90 min », « deux heures » → minutes */
const DUR = String.raw`(?:(\d+(?:[.,]\d+)?|une?|one|an|una|uma?|eine|deux|two|dos|dois|duas|zwei|due|trois|three|tres|drei|tre) ?(?:h\b|h(?=\d)|hrs?\b|heures?\b|hours?\b|horas?\b|stunden?\b|ore\b|ora\b|小时|小時) ?(\d{1,2})?(?: ?min\w*)?|(\d{2,3}) ?(?:mn\b|min\w*|分钟|分鐘))`;
const mins = (h?: string, m?: string, only?: string) => (only ? Number(only) : Math.round((WORDS[h!] ?? Number((h ?? '0').replace(',', '.'))) * 60) + Number(m ?? 0));

const decade = (n: number) => (n >= 100 ? n : n <= 20 ? 2000 + n : 1900 + n);

export function parsePlain(text: string, now = new Date()): PlainQuery {
  let t = ` ${fold(text)} `;
  const q: PlainQuery = { genres: [] };
  const take = (re: RegExp, f: (m: RegExpMatchArray) => void): boolean => {
    const m = t.match(re);
    if (!m) return false;
    f(m);
    t = t.replace(m[0], ' ');
    return true;
  };

  take(new RegExp(String.raw`(?:moins de|moins d'|maximum|max|pas plus de|under|less than|shorter than|below|menos de|unter|weniger als|kurzer als|meno di|少于|少於) ?${DUR}`), (m) => (q.maxMin = mins(m[1], m[2], m[3])));
  take(new RegExp(String.raw`(?:plus de|plus d'|minimum|over|more than|longer than|mas de|mais de|uber|langer als|mehr als|piu di|超过|超過) ?${DUR}`), (m) => (q.minMin = mins(m[1], m[2], m[3])));
  if (take(/\b(court|courts|courte|courtes|short|corto|corta|kurz\w*|breve)\b/, () => {})) q.maxMin ??= 95;

  // Années : intervalle, avant / après, décennie, année seule
  take(/\b(?:entre|de|between|from|von|zwischen|dal) ?(19\d\d|20\d\d) ?(?:et|a|and|to|y|e|und|bis|al|-) ?(19\d\d|20\d\d)\b/, (m) => ([q.from, q.to] = [Number(m[1]), Number(m[2])].sort((a, b) => a - b)));
  take(/\b(?:avant|before|antes de|vor|prima del) ?(19\d\d|20\d\d)\b/, (m) => (q.to = Number(m[1]) - 1));
  take(/\b(?:apres|depuis|after|since|despues de|desde|depois de|nach|seit|dopo il|dal) ?(19\d\d|20\d\d)\b/, (m) => (q.from = Number(m[1])));
  const setDecade = (y: number) => {
    q.from = y;
    q.to = y + 9;
  };
  take(/\b(?:annees|anos|anni|die|the) ?'?(\d{4}|\d{2})(?: ?'?s|er)?\b(?! ?(?:min|h\b))/, (m) => setDecade(decade(Number(m[1]))));
  if (q.from === undefined && q.to === undefined) take(/(?:^| )'?(\d{4}|\d{2}) ?(?:'?s|er)\b/, (m) => setDecade(decade(Number(m[1]))));
  if (q.from === undefined && q.to === undefined) take(/(\d{2,4}) ?年代/, (m) => setDecade(decade(Number(m[1]))));
  if (q.from === undefined && q.to === undefined) {
    const w = t.match(/\b(?:annees )?(quatre-vingt-dix|quatre-vingts?|soixante-dix|soixante|cinquante|seventies|eighties|nineties|sixties|fifties)\b/);
    if (w && (/annees/.test(w[0]) || /ies$/.test(w[1]))) {
      setDecade(1900 + TENS[w[1]]);
      t = t.replace(w[0], ' ');
    }
  }
  if (q.from === undefined && q.to === undefined) take(/\b(19[2-9]\d|20[0-4]\d)\b/, (m) => (q.from = q.to = Number(m[1])));
  if (take(/\b(recents?|recentes?|recently|new|nouveaux?|nouvelles?|neue?n?|novos?|nuevos?|nuov[oi])\b|最新/, () => {})) q.sort = 'dateAdded';
  if (take(/\b(vieux|vieille|anciens?|old|classiques?|classics?|viej[oa]s?|antig[oa]s?|alte?|vecchi[oa]?)\b/, () => {}) && q.to === undefined) q.to = now.getFullYear() - 30;

  if (take(/\b(?:non vus?|non vues?|pas (?:encore )?vus?|pas (?:encore )?vues?|jamais vus?|jamais vues?|unwatched|unseen|not watched|sin ver|nao vistos?|ungesehene?|non vist[oi])\b|未看|没看过|沒看過/, () => {})) q.watched = false;
  else if (take(/\b(?:deja vus?|deja vues?|already (?:seen|watched)|a revoir)\b/, () => {})) q.watched = true;
  if (take(/\b(?:bien notes?|bien notees?|mieux notes?|meilleurs?|meilleures?|top rated|best|good|bons?|bonnes?|mejores?|melhores|beste?n?|gute?r?|migliori|bei|buon[oi]?)\b|高分|好看/, () => {})) {
    q.minRating = 7;
    q.sort ??= 'rating';
  }
  if (take(/\b(?:au hasard|surprise|random|aleatoire|al azar|zufallig|a caso)\b/, () => {})) q.random = true;

  // « dessin animé » avant « animé », et les genres avant le type
  if (/\bdessins? animes?\b/.test(t)) {
    q.genres.push('animation');
    t = t.replace(/\bdessins? animes?\b/, ' ');
  }
  for (const [k, re] of Object.entries(GENRES)) if (take(re, () => {}) && !q.genres.includes(k)) q.genres.push(k);
  if (/\b(films?|movies?|peliculas?|filmes?|spielfilme?)\b|电影|電影/.test(t)) q.type = 'movie';
  else if (/\b(series?|serie|shows?|tv shows?|serien)\b|剧集|劇集|电视剧|電視劇/.test(t)) q.type = 'show';
  return q;
}

/** Assez de critères pour proposer une liste (sinon « Action » ou « 1917 » restent de simples titres) */
export function isPlain(q: PlainQuery): boolean {
  const n = Math.min(q.genres.length, 2) + [q.maxMin ?? q.minMin, q.from ?? q.to, q.watched, q.minRating ?? q.sort, q.type, q.random].filter((x) => x !== undefined).length;
  return n >= 2;
}

/** Le genre d'un serveur (« Science-Fiction & Fantastique ») correspond-il ? Un film sans genre connu ne passe pas. */
export const hasGenre = (it: MediaItem, key: string): boolean => (it.genres ?? []).some((g) => GENRES[key].test(fold(g)));

export function matches(it: MediaItem, q: PlainQuery): boolean {
  if (it.type !== 'movie' && it.type !== 'show') return false;
  if (q.type && it.type !== q.type) return false;
  if (!q.genres.every((g) => hasGenre(it, g))) return false;
  const min = it.duration ? it.duration / 60 : undefined;
  if (q.maxMin !== undefined && (min === undefined || min > q.maxMin)) return false;
  if (q.minMin !== undefined && (min === undefined || min < q.minMin)) return false;
  if (q.from !== undefined && (!it.year || it.year < q.from)) return false;
  if (q.to !== undefined && (!it.year || it.year > q.to)) return false;
  if (q.watched !== undefined && !!it.watched !== q.watched) return false;
  return q.minRating === undefined || (it.rating ?? 0) >= q.minRating;
}
