import { httpText } from '../direct/http';
import { tr } from '../i18n';

/** Définitions du Wiktionnaire (libre, sans clé), dans la langue du livre */
const SECTION: Record<string, RegExp> = {
  fr: /^français/i, en: /^english/i, es: /^español/i, pt: /^português/i, de: /\(deutsch\)|^deutsch/i, it: /^italiano/i, zh: /^(漢語|汉语|中文)/, ja: /^日本語/,
};
/** Rubriques sans définition */
const SKIP = /étymologie|prononciation|traduction|anagramme|références|voir aussi|homophone|dérivé|apparent|synonyme|vocabulaire|etymology|pronunciation|translation|anagram|references|see also|further reading|derived|related|descendants|alternative forms|etimolog|pronunci|pronúncia|traduc|tradu[çz]|referenci|referênci|véase|ver também|sinónim|sinônim|sinonimi|übersetzung|referenzen|herkunft|aussprache|worttrennung|quellen|proverbi|pronunc|sillabazione|altri progetti|note/i;

export interface Definition { word: string; parts: { head: string; lines: string[] }[]; url: string }

/** Extrait lisible d'une page du Wiktionnaire : la bonne langue, sans étymologie ni traductions */
export function parseWiki(text: string, lang: string): Definition['parts'] {
  const parts: Definition['parts'] = [];
  const blocks = text.split(/^(={2,6})\s*(.+?)\s*\1\s*$/m);
  let inLang = false;
  let any = false;
  // Ordre du découpage : texte, puis (niveau, titre, texte) répétés
  for (let i = 1; i < blocks.length; i += 3) {
    const level = blocks[i].length;
    const head = blocks[i + 1];
    if (level === 2) {
      if (any) break;
      inLang = (SECTION[lang] ?? /./).test(head);
      any = inLang;
      if (!inLang) continue;
    }
    if (!inLang || SKIP.test(head)) continue;
    const lines = blocks[i + 2].split('\n').map((l) => l.trim()).filter((l) => l.length > 2);
    if (lines.length) parts.push({ head: level === 2 ? '' : head, lines: lines.slice(0, 8) });
    if (parts.length >= 4) break;
  }
  return parts;
}

export async function define(raw: string, lang = 'fr'): Promise<Definition> {
  const wiki = SECTION[lang] ? lang : 'en';
  const word = raw.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').replace(/^(?:[ldcjmtsn]|qu|dell|all|nell|un)['’](?=\p{L}{2})/iu, '');
  if (!word) throw new Error(tr("Aucune définition trouvée"));
  for (const w of [...new Set([word.toLowerCase(), word, word[0].toUpperCase() + word.slice(1).toLowerCase()])]) {
    const r = await httpText(`https://${wiki}.wiktionary.org/w/api.php?action=query&prop=extracts&explaintext=1&redirects=1&format=json&formatversion=2&origin=*&titles=${encodeURIComponent(w)}`, { timeoutMs: 12000 });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const page = (JSON.parse(r.text) as { query?: { pages?: { extract?: string; title: string }[] } }).query?.pages?.[0];
    const parts = page?.extract ? parseWiki(page.extract, wiki) : [];
    if (parts.length) return { word: page!.title, parts, url: `https://${wiki}.wiktionary.org/wiki/${encodeURIComponent(page!.title)}` };
  }
  throw new Error(tr("Aucune définition trouvée"));
}
