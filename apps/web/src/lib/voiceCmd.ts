/**
 * Commandes à la voix : le texte reconnu par Android → une action. Tout ce qui n'est pas une commande reste une recherche.
 * Les mots des langues de l'app sont tous acceptés, quelle que soit la langue choisie.
 */
export type VoiceCmd =
  | { do: 'play' | 'search'; what: string }
  | { do: 'seek'; by: number }
  | { do: 'jump'; to: number }
  | { do: 'pause' | 'resume' | 'next' }
  | { do: 'subs' | 'audio'; lang: string }
  | { do: 'open'; to: string };

/** Minuscules sans accents, caractère pour caractère : les positions restent celles du texte d'origine */
const fold = (t: string) => [...t].map((c) => { const f = c.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(); return f.length === c.length ? f : c; }).join('').replace(/[’`]/g, "'");

const LANGS: [string, RegExp][] = [
  ['fr', /\b(franc|french|frz|franz)|\bv\.?f\.?\b|法/], ['en', /\b(angl|engl|ingl)|英/], ['es', /\b(espa[gn]|spani|spagn|castel)|西班牙/], ['de', /\b(allem|germ|alem|deuts|tedes)|德/],
  ['it', /\b(ital)|意/], ['pt', /\b(portu)|葡/], ['ja', /\b(japo|japa|giapp)|日/], ['zh', /\b(chin|cine)|中文/], ['ko', /\b(core[ea]|kore)|韩|韓/], ['ru', /\b(russ?[eoia])|俄/], ['ar', /\b(arab)|阿拉伯/], ['nl', /\b(neer|dutch|holl|niede|oland)|荷/],
];
const langIn = (t: string) => LANGS.find(([, r]) => r.test(t))?.[0];

const WORDS: Record<string, number> = { un: 1, une: 1, one: 1, uno: 1, una: 1, um: 1, uma: 1, ein: 1, eine: 1, einer: 1, a: 1, an: 1, deux: 2, two: 2, dos: 2, dois: 2, duas: 2, zwei: 2, due: 2, trois: 3, three: 3, tres: 3, drei: 3, tre: 3, cinq: 5, five: 5, cinco: 5, funf: 5, cinque: 5, dix: 10, ten: 10, diez: 10, dez: 10, zehn: 10, dieci: 10, quinze: 15, fifteen: 15, quince: 15, funfzehn: 15, quindici: 15, vingt: 20, twenty: 20, veinte: 20, vinte: 20, zwanzig: 20, venti: 20, trente: 30, thirty: 30, treinta: 30, trinta: 30, dreissig: 30, trenta: 30 };
const NUM = `(\\d+|${Object.keys(WORDS).sort((a, b) => b.length - a.length).join('|')})`;
const num = (s: string) => (/^\d/.test(s) ? parseInt(s, 10) : WORDS[s] ?? 0);
/** « 1 h 20 », « 5 minutes », « une minute 30 », « 90 secondes », « 5分钟 » → secondes */
export function duration(t: string): number {
  let secs = 0;
  let hit = false;
  let last = 0;
  const re = new RegExp(`${NUM}\\s*(heures?|hours?|horas?|stunden?|ore|ora|h|小时|小時|minutes?|minutos?|minuten?|minuti|minuto|min|mn|分钟|分鐘|分|secondes?|seconds?|segundos?|sekunden?|secondi|secondo|sec|s|秒)(?![a-z])\\s*(\\d+(?!\\d))?(?!\\s*(?:min|sec|seg|sek|m|s|分|秒))`, 'g');
  for (const m of t.matchAll(re)) {
    hit = true;
    last = /^(h|st|or|小)/.test(m[2]) ? 3600 : /^(m|分)/.test(m[2]) ? 60 : 1;
    secs += num(m[1]) * last + (m[3] ? (parseInt(m[3], 10) * last) / 60 : 0);
  }
  return hit ? Math.round(secs) : 0;
}

const PAGES: [RegExp, string][] = [
  [/^(l'|the |el |o |die |la )?(accueil|home|inicio|startseite)( page| screen)?$|^首页$|^首頁$/, '/'],
  [/telechargement|downloads?$|descargas|scaricati|下载|下載/, '/downloads'],
  [/^(ma |my |mi |minha |meine |la mia )(liste?|lista)$|^我的片/, '/mylist'],
  [/^(la )?(tv|tele|television|fernsehen)( en)?( direct| live| in diretta| en directo| ao vivo)?$|^live tv$|^电视$|^電視$/, '/live'],
  [/^(les |the |los |as |die |le )?(reglages|parametres|settings|ajustes|configuracoes|einstellungen|impostazioni)$|^设置$|^設定$/, '/settings'],
  [/^(les |my |the )?(podcasts?)$|^播客$/, '/podcasts'],
  [/^(mes |my |mis |meus |meine |i miei )?(jeux|games|juegos|jogos|spiele|giochi)$|^游戏$|^遊戲$/, '/games'],
];

const PLAY = /^(?:(?:tu peux |peux-tu |s'il te plait |please |bitte |por favor )?(?:mets?-?(?:moi)?|mettre|remets?|lance-?(?:moi)?|lancer|lis|joue|jouer|regarder?|ecouter?|je (?:veux|voudrais) (?:voir|regarder|ecouter)|play|put on|watch|start|listen to|i want to (?:watch|see|hear)|pon(?:me)?|poner|reproduce|reproducir|quiero ver|ver|coloca|colocar|toca|tocar|assistir|quero ver|spiele?|starte|schalte|zeige?|ich mochte|metti|mettere|riproduci|guarda|fammi vedere|voglio vedere)\s+|(?:播放|我想看|我要看|放)\s*)(?:(?:le film|la serie|la chaine|l'episode|l'album|le groupe|la chanson|la radio|the (?:movie|show|channel|album|song)|channel|la pelicula|el canal|la cancion|o filme|a serie|o canal|a musica|den film|die serie|den sender|das album|il film|la canzone|il canale)\s+)?(.+)$/;
const FIND = /^(?:(?:cherche-?(?:moi)?|chercher|recherche|rechercher|trouve-?(?:moi)?|search(?: for)?|find|look for|busca|buscar|procura|procurar|suche(?: nach)?|finde|cerca|trova)\s+|(?:搜索|搜尋|查找|尋找)\s*)(.+)$/;
const OPEN = /^(?:(?:ouvre|ouvrir|va (?:dans|a|aux|sur)|affiche|montre|open|go to|show(?: me)?|abre|abrir|ve a|ir a|muestra|abra|va para|mostra|offne|geh zu|apri|vai a)\s+|(?:打开|打開)\s*)(.+)$/;
const OFF = /\b(sans|desactive|enleve|coupe|retire|off|no|without|remove|disable|hide|sin|quita|desactiva|sem|tira|desativa|ohne|aus|ausschalten|senza|togli|disattiva)\b|关闭|關閉|不要/;

export function parseVoice(said: string): VoiceCmd {
  const raw = said.normalize('NFC').replace(/[.!?。！？]+$/, '').trim();
  const t = fold(raw);
  const tail = (m: RegExpExecArray) => raw.slice(raw.length - m[1].length).trim();
  if (/^(pause|(mets?|met|mettre|put|pon) (en |sur |on )?(la )?pausa?e?|pausa|stop|arrete|pausiere?n?|anhalten|metti in pausa|en pausa|暂停|暫停)$/.test(t)) return { do: 'pause' };
  if (/^(play|lecture|reprends?|reprendre|continue|continuer|resume|unpause|reanuda|continua|continuar|retoma|weiter|fortsetzen|riprendi|继续|繼續|播放)$/.test(t)) return { do: 'resume' };
  if (/^(passe (a|au) )?(l'|le |the |el |o |play |il |la )?(episode |chanson |titre |morceau )?(suivante?|next( episode| song| track| one)?|siguiente( episodio| cancion)?|(episodio |cancion )(siguiente|seguinte|successivo)|proxim[oa]( episodio| musica)?|nachste[rs]?( folge| lied| titel)?|prossim[oa]( episodio| canzone)?|下一集|下一首)$/.test(t)) return { do: 'next' };
  const secs = duration(t);
  if (secs || /^(avance|recule|forward|rewind|skip|adelanta|retrocede|avanca|vorspulen|zuruckspulen|avanti|indietro|快进|快進|后退|後退)( un peu| a bit)?$/.test(t)) {
    if (/(recule|(revien|retour|remonte).*(arriere)?|rewind|\bback\b|retroced|atras|\bvolta|zuruck|indietro|后退|後退|倒退)/.test(t)) return { do: 'seek', by: -(secs || 30) };
    if (/(avance|saute|passe|forward|skip|ahead|adelanta|avanza|salta|avanca|adianta|\bpula|\bvor|uberspring|avanti|快进|快進|快轉|前进|前進)/.test(t)) return { do: 'seek', by: secs || 30 };
    if (/^(va|aller|go|jump|ve|ir|vai|geh|spring|跳)/.test(t)) return { do: 'jump', to: secs };
  }
  if (/sous[- ]?titre|subtitle|caption|subtitul|legenda|untertitel|sottotitol|字幕/.test(t)) {
    const lang = langIn(t);
    if (lang || OFF.test(t) || t.split(/\s+/).length <= 4) return { do: 'subs', lang: OFF.test(t) ? 'off' : lang ?? '' };
  }
  const spoken = /\b(audio|langue|piste|voix|version|language|idioma|sprache|lingua|ton|doublage|dub|vf)\b|语言|語言|配音/.test(t) || /^(en|in|auf|em) \S+$/.test(t) || /^(mets?|parle|switch to|pon|metti) (en|in|auf|em) \S+$/.test(t);
  const lang = spoken ? langIn(t) : undefined;
  if (lang) return { do: 'audio', lang };
  const open = OPEN.exec(t);
  const page = PAGES.find(([r]) => r.test((open?.[1] ?? t).trim()));
  if (page) return { do: 'open', to: page[1] };
  const find = FIND.exec(t);
  if (find) return { do: 'search', what: tail(find) };
  const play = PLAY.exec(t);
  if (play) return { do: 'play', what: tail(play) };
  return { do: 'search', what: raw };
}
