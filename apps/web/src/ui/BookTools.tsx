import { useEffect, useRef, useState, type MutableRefObject, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { MediaItem } from '@umh/types';
import type { ReaderInfo } from '../direct/types';
import { setSetting, useSettings, useStore } from '../lib/store';
import { blockEls, guessLang, pieces, plain, rangeOf, spotOf, type Spot } from '../lib/bookText';
import { addHighlight, highlightsStore, inside, ofBook, removeHighlight, type Highlight, type HlColor } from '../lib/highlights';
import { define, type Definition } from '../lib/dictionary';
import { hush, onSpeech, speak, speechAvailable, type Said } from '../lib/speech';
import { gtx } from '../lib/translate';
import { shareText } from '../lib/share';
import { openExternal } from '../lib/external';
import { audioStore } from '../player/audioStore';
import { lang as uiLang, tr } from '../i18n';
import { Icon } from './icons';
import { Sheet, SheetItem } from './Sheet';
import { toast } from './toast';

const COLORS: HlColor[] = ['yellow', 'green', 'pink'];
const RATES = [0.8, 1, 1.2, 1.5, 1.8];

const articleOf = (box: HTMLElement | null, ch: number) => box?.querySelector<HTMLElement>(`.rd-chapter[data-i="${ch}"] article`) ?? null;

/** Premier paragraphe visible à l'écran */
function firstVisible(box: HTMLElement | null, ch: number): number {
  const a = articleOf(box, ch);
  if (!a) return 0;
  const i = blockEls(a).findIndex((b) => b.getBoundingClientRect().bottom > 90);
  return Math.max(0, i);
}

interface Pick { ch: number; from: Spot; to: Spot; text: string }

/**
 * Outils d'un livre : lecture à voix haute, surlignage, définitions.
 * `tap` est appelé avant d'afficher les commandes : renvoie vrai si le toucher concernait un surlignage ou une sélection.
 */
export function BookTools({ refId, item, info, page, scroller, chapterHtml, goTo, tap, raised }: {
  refId: string;
  item: MediaItem | null;
  info: ReaderInfo;
  page: number;
  scroller: RefObject<HTMLDivElement | null>;
  chapterHtml: (i: number) => Promise<string>;
  goTo: (i: number, smooth?: boolean) => void;
  /** Commandes de la liseuse affichées : la barre se place au-dessus */
  raised: boolean;
  tap: MutableRefObject<((x: number, y: number) => boolean) | null>;
}) {
  const s = useSettings();
  const all = useStore(highlightsStore);
  const [pick, setPick] = useState<Pick | null>(null);
  const [list, setList] = useState(false);
  const [touched, setTouched] = useState<string | null>(null);
  const [def, setDef] = useState<{ word: string; d?: Definition; text?: string; err?: string } | null>(null);
  const lang = useRef<string | undefined>(undefined);
  const title = item?.title ?? tr("Lecture");

  /* ------------------------------------------------------------ Surlignage */
  const mine = ofBook(all, refId);
  const key = mine.map(([k, h]) => k + h.color).join();
  useEffect(() => {
    const css = (globalThis as { CSS?: { highlights?: Map<string, unknown> } }).CSS?.highlights;
    const Hl = (globalThis as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
    const box = scroller.current;
    if (!css || !Hl || !box) return;
    const paint = () => {
      for (const c of COLORS) {
        const ranges = mine.filter(([, h]) => h.color === c).flatMap(([, h]) => {
          const a = articleOf(box, h.ch);
          const r = a && rangeOf(blockEls(a), h.from, h.to);
          return r ? [r] : [];
        });
        css.set(`umh-${c}`, new Hl(...ranges));
      }
    };
    paint();
    // Les chapitres se chargent en approchant de l'écran
    const mo = new MutationObserver((m) => m.some((x) => [...x.addedNodes].some((n) => n.nodeName === 'ARTICLE')) && paint());
    mo.observe(box, { childList: true, subtree: true });
    return () => {
      mo.disconnect();
      for (const c of COLORS) css.delete(`umh-${c}`);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    let t = 0;
    const on = () => {
      window.clearTimeout(t);
      t = window.setTimeout(() => {
        const sel = document.getSelection();
        const r = sel && sel.rangeCount && !sel.isCollapsed ? sel.getRangeAt(0) : null;
        const chapter = (r?.startContainer.parentElement)?.closest<HTMLElement>('.rd-chapter');
        const art = chapter?.querySelector('article');
        if (!r || !art || !art.contains(r.endContainer) || !plain(r.toString())) return setPick(null);
        const blocks = blockEls(art);
        const from = spotOf(blocks, r.startContainer, r.startOffset);
        const to = spotOf(blocks, r.endContainer, r.endOffset);
        setPick(from && to ? { ch: +(chapter!.dataset.i ?? 0), from, to, text: plain(r.toString()) } : null);
      }, 220);
    };
    document.addEventListener('selectionchange', on);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener('selectionchange', on);
    };
  }, []);
  const unselect = () => {
    document.getSelection()?.removeAllRanges();
    setPick(null);
  };

  tap.current = (x, y) => {
    if (pick) {
      unselect();
      return true;
    }
    const d = document as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null };
    const c = d.caretRangeFromPoint?.(x, y);
    const chapter = c?.startContainer.parentElement?.closest<HTMLElement>('.rd-chapter');
    const art = chapter?.querySelector('article');
    const at = c && art ? spotOf(blockEls(art), c.startContainer, c.startOffset) : null;
    const hit = at ? mine.find(([, h]) => h.ch === +(chapter!.dataset.i ?? 0) && inside(h, at)) : undefined;
    if (hit) setTouched(hit[0]);
    return !!hit;
  };

  const show = (h: Highlight) => {
    setList(false);
    goTo(h.ch, false);
    let n = 0;
    const t = window.setInterval(() => {
      const a = articleOf(scroller.current, h.ch);
      const el = a && blockEls(a)[h.from.b];
      if (el) el.scrollIntoView({ block: 'center' });
      if (el || ++n > 40) window.clearInterval(t);
    }, 150);
  };

  const langOf = async (): Promise<string | undefined> => {
    if (lang.current) return lang.current;
    const t = document.createElement('template');
    for (const i of [page, Math.min(info.count - 1, page + 1)]) {
      t.innerHTML = await chapterHtml(i).catch(() => '');
      lang.current = guessLang(t.content.textContent ?? '');
      if (lang.current) break;
    }
    return lang.current;
  };
  const lookUp = async (word: string) => {
    setDef({ word });
    try {
      const d = await define(word, (await langOf()) ?? uiLang.slice(0, 2));
      setDef({ word, d });
    } catch (e) {
      setDef({ word, err: (e as Error).message });
    }
  };
  const translate = async (text: string) => {
    setDef({ word: tr("Traduction") });
    try {
      setDef({ word: tr("Traduction"), text: (await gtx(text.slice(0, 1500), uiLang)).out });
    } catch (e) {
      setDef({ word: tr("Traduction"), err: (e as Error).message });
    }
  };

  /* ---------------------------------------------------------- À voix haute */
  const [voice, setVoice] = useState<{ on: boolean; ch: number; b: number } | null>(null);
  const v = useRef(voice);
  v.current = voice;
  /** Numéro de la lecture en cours : les événements d'une lecture arrêtée sont ignorés */
  const run = useRef(0);
  /** Dernier chapitre mis en file, et ses morceaux */
  const queued = useRef<{ ch: number; ids: string[] }>({ ch: 0, ids: [] });
  const rate = useRef(s.bookVoiceRate);
  rate.current = s.bookVoiceRate;

  const partsOf = async (n: number, ch: number, from: number): Promise<Said[]> => {
    const t = document.createElement('template');
    t.innerHTML = await chapterHtml(ch);
    return blockEls(t.content).flatMap((el, b) => (b < from ? [] : pieces(el.textContent ?? '').map((text, p) => ({ id: `${n}:${ch}:${b}:${p}`, text }))));
  };
  /** Met un chapitre en file (le suivant s'il n'a pas de texte) ; faux à la fin du livre */
  const queueChapter = async (n: number, ch: number, from: number, flush: boolean): Promise<boolean> => {
    for (let c = ch; c < info.count; c++) {
      const items = await partsOf(n, c, c === ch ? from : 0);
      if (run.current !== n) return true;
      if (!items.length) continue;
      queued.current = { ch: c, ids: items.map((x) => x.id) };
      await speak(items, { lang: await langOf(), rate: rate.current, flush, title, text: tr("Lecture à voix haute") });
      return true;
    }
    return false;
  };
  const startAt = async (ch: number, b: number) => {
    const n = ++run.current;
    setVoice({ on: true, ch, b });
    // La musique ne couvre pas la voix
    if (audioStore.get().playing) audioStore.set((x) => ({ ...x, playing: false }));
    try {
      if (!(await queueChapter(n, ch, b, true))) stop();
    } catch (e) {
      if (run.current !== n) return;
      const m = (e as Error).message;
      toast(m === 'no-voice' || m === 'no-lang' ? tr("Aucune voix installée pour cette langue. Réglages Android → Synthèse vocale.") : m, 'err', undefined, 7000);
      pause();
    }
  };
  const pause = () => {
    run.current++;
    hush();
    setVoice((x) => x && { ...x, on: false });
  };
  const stop = () => {
    run.current++;
    hush();
    setVoice(null);
  };
  const jump = (d: number) => {
    const x = v.current;
    if (!x) return;
    if (x.b + d < 0) return void startAt(Math.max(0, x.ch - 1), 0);
    void startAt(x.ch, x.b + d);
  };
  useEffect(() => {
    const off = onSpeech((e) => {
      if (e.type === 'interrupted') return void (v.current?.on && pause());
      const [n, ch, b] = (e.id ?? '').split(':').map(Number);
      if (n !== run.current) return;
      const q = queued.current;
      const i = q.ids.indexOf(e.id!);
      if (e.type === 'start') {
        setVoice({ on: true, ch, b });
        // Chapitre suivant préparé avant la fin de celui-ci : pas de silence, même écran éteint
        if (ch === q.ch && i >= q.ids.length - 4) {
          queued.current = { ch: ch + 1, ids: q.ids };
          void queueChapter(n, ch + 1, 0, false).then((more) => {
            if (!more) queued.current.ch = info.count;
          }).catch(() => {});
        }
      } else if (q.ch >= info.count && i === q.ids.length - 1) stop();
    });
    return () => {
      off();
      run.current++;
      hush();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refId]);
  // Paragraphe lu : mis en valeur, et suivi à l'écran
  useEffect(() => {
    if (!voice) return;
    let el: HTMLElement | undefined;
    let n = 0;
    const mark = () => {
      const a = articleOf(scroller.current, voice.ch);
      el = a ? blockEls(a)[voice.b] : undefined;
      if (!el) return false;
      el.classList.add('rd-said');
      const r = el.getBoundingClientRect();
      if (r.top < 80 || r.bottom > window.innerHeight - 150) el.scrollIntoView({ block: r.height > window.innerHeight / 2 ? 'start' : 'center', behavior: 'smooth' });
      return true;
    };
    if (!mark()) goTo(voice.ch, false);
    const t = window.setInterval(() => (el || mark() || ++n > 40) && window.clearInterval(t), 200);
    return () => {
      window.clearInterval(t);
      el?.classList.remove('rd-said');
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voice?.ch, voice?.b, !voice]);
  const speed = () => {
    const next = RATES[(RATES.indexOf(s.bookVoiceRate) + 1) % RATES.length];
    setSetting('bookVoiceRate', next);
    rate.current = next;
    if (v.current?.on) void startAt(v.current.ch, v.current.b);
  };

  const sel = touched ? all[touched] : undefined;
  return (
    <>
      <div className="rd-modes">
        {speechAvailable() && !voice && <button onClick={() => void startAt(page, firstVisible(scroller.current, page))}><Icon name="headphones" size={16} /> {tr("Lire à voix haute")}</button>}
        <button onClick={() => setList(true)}><Icon name="bookmark" size={16} /> {tr("Passages")}{mine.length ? ` · ${mine.length}` : ''}</button>
      </div>
      {voice && !pick && createPortal(
        <div className={`rd-voice ${raised ? 'raised' : ''}`} role="toolbar" aria-label={tr("Lecture à voix haute")} onClick={(e) => e.stopPropagation()}>
          <button onClick={() => jump(-1)} aria-label={tr("Paragraphe précédent")}><Icon name="skip-back" size={22} /></button>
          <button className="main" onClick={() => (voice.on ? pause() : void startAt(voice.ch, voice.b))} aria-label={voice.on ? tr("Pause") : tr("Lecture")}><Icon name={voice.on ? 'pause' : 'play'} size={24} /></button>
          <button onClick={() => jump(1)} aria-label={tr("Paragraphe suivant")}><Icon name="skip-fwd" size={22} /></button>
          <button onClick={speed} aria-label={tr("Vitesse")}>{s.bookVoiceRate}×</button>
          <button onClick={stop} aria-label={tr("Fermer")}><Icon name="x" size={20} /></button>
        </div>, document.body)}
      {pick && createPortal(
        <div className={`rd-voice ${raised ? 'raised' : ''}`} role="toolbar" aria-label={tr("Passage sélectionné")} onClick={(e) => e.stopPropagation()}>
          {COLORS.map((c) => (
            <button key={c} className={`hl-dot ${c}`} aria-label={{ yellow: tr("Surligner en jaune"), green: tr("Surligner en vert"), pink: tr("Surligner en rose") }[c]} onClick={() => { addHighlight({ ref: refId, title, ch: pick.ch, from: pick.from, to: pick.to, text: pick.text, color: c }); unselect(); }} />
          ))}
          {pick.text.split(' ').length <= 3 && <button className="txt" onClick={() => { void lookUp(pick.text); unselect(); }}>{tr("Définition")}</button>}
          <button className="txt" onClick={() => { void translate(pick.text); unselect(); }}>{tr("Traduire")}</button>
        </div>, document.body)}
      {def && (
        <Sheet over onClose={() => setDef(null)} label={def.d?.word ?? def.word}>
          <div className="sheet-title">{def.d?.word ?? def.word}</div>
          <div className="dict">
            {!def.d && !def.err && def.text === undefined && <div className="spinner" />}
            {def.err && <p className="muted">{def.err}</p>}
            {def.text !== undefined && <p>{def.text}</p>}
            {def.d?.parts.map((p, i) => (
              <div key={i}>
                {p.head && <h4>{p.head}</h4>}
                {p.lines.map((l, k) => <p key={k}>{l}</p>)}
              </div>
            ))}
            {def.d && <button className="btn btn-soft btn-sm" onClick={() => openExternal(def.d!.url)}><Icon name="link" size={15} /> Wiktionary</button>}
          </div>
        </Sheet>
      )}
      {sel && (
        <Sheet over onClose={() => setTouched(null)} label={tr("Passage surligné")}>
          <div className="hl-quote">{sel.text}</div>
          <SheetItem icon={<Icon name="share" />} label={tr("Partager")} onClick={() => { void shareText(`« ${sel.text} »\n${sel.title}`, sel.title); setTouched(null); }} />
          <SheetItem icon={<Icon name="trash" />} label={tr("Effacer le surlignage")} onClick={() => { removeHighlight(touched!); setTouched(null); }} />
        </Sheet>
      )}
      {list && (
        <Sheet over wide onClose={() => setList(false)} label={tr("Passages surlignés")}>
          <div className="sheet-title">{tr("Passages surlignés")}</div>
          {!mine.length && <p className="muted" style={{ padding: '0 20px 20px' }}>{tr("Appuie longtemps sur un mot, étends la sélection, puis choisis une couleur. Un mot seul propose aussi sa définition.")}</p>}
          {mine.map(([k, h]) => (
            <div key={k} className="hl-row">
              <button onClick={() => show(h)}><i className={`hl-dot ${h.color}`} /><span>{h.text}<small>{tr("Chapitre")} {h.ch + 1}</small></span></button>
              <button className="icon-btn" onClick={() => removeHighlight(k)} aria-label={tr("Effacer le surlignage")}><Icon name="trash" size={18} /></button>
            </div>
          ))}
          {mine.length > 1 && <SheetItem icon={<Icon name="share" />} label={tr("Tout partager")} onClick={() => void shareText(`${title}\n\n${mine.map(([, h]) => `« ${h.text} »`).join('\n\n')}`, title)} />}
        </Sheet>
      )}
    </>
  );
}
