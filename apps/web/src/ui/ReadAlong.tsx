import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { MediaItem, StreamInfo } from '@umh/types';
import { getStream, search } from '../direct/engine';
import { blockEls, plain } from '../lib/bookText';
import { addAnchor, blockAt, chapterAnchors, findSpoken, matching, merge, pairsStore, savePair, textAt, timeAt, type Anchor, type Block } from '../lib/readAlong';
import { useStore } from '../lib/store';
import { Ear, type HeardWord } from '../plugins';
import { audioCmd, audioStore, playQueue } from '../player/audioStore';
import { earReady, voiceLang } from '../player/listen';
import { tr } from '../i18n';
import { Icon } from './icons';
import { Sheet, SheetItem } from './Sheet';
import { toast } from './toast';
import { firstVisible, useSaid } from './useSaid';

/** Suit le livre audio dans le texte. Monté seulement pendant l'écoute. */
export function ReadAlong({ refId, title, count, page, scroller, chapterHtml, goTo, raised, langOf, onClose }: {
  refId: string;
  title: string;
  count: number;
  page: number;
  scroller: RefObject<HTMLDivElement | null>;
  chapterHtml: (i: number) => Promise<string>;
  goTo: (i: number, smooth?: boolean) => void;
  raised: boolean;
  langOf: () => Promise<string | undefined>;
  onClose: () => void;
}) {
  const pair = useStore(pairsStore, (all) => all[refId]);
  const [choices, setChoices] = useState<MediaItem[] | null>(null);
  const [blocks, setBlocks] = useState<Block[] | null>(null);
  const [stream, setStream] = useState<StreamInfo | null>(null);
  const [spot, setSpot] = useState<{ ch: number; b: number } | null>(null);
  const [fix, setFix] = useState(false);
  const audio = pair?.audio;
  const mine = useStore(audioStore, (s) => s.queue[s.index]?.id === audio?.id && !!audio);
  const playing = useStore(audioStore, (s) => s.playing);
  const position = useStore(audioStore, (s) => Math.floor(s.position));

  // Livre audio : celui déjà choisi, celui qu'on écoute, sinon une recherche par titre
  useEffect(() => {
    if (pair) return;
    const cur = audioStore.get();
    const now = cur.queue[cur.index];
    let off = false;
    void search(title, 40)
      .then((l) => {
        if (off) return;
        const good = matching(title, now ? [now, ...l.filter((x) => x.id !== now.id)] : l);
        if (good.length === 1) savePair(refId, { audio: good[0], anchors: [], at: 0 });
        else setChoices(good.length ? good : l.filter((x) => x.type === 'book'));
      })
      .catch(() => !off && setChoices([]));
    return () => {
      off = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refId, !pair]);

  // Texte entier : chaque paragraphe reçoit sa place dans le livre
  useEffect(() => {
    let off = false;
    void (async () => {
      const out: Block[] = [];
      let at = 0;
      for (let ch = 0; ch < count && !off; ch++) {
        const t = document.createElement('template');
        t.innerHTML = await chapterHtml(ch).catch(() => '');
        blockEls(t.content).forEach((el, b) => {
          const text = plain(el.textContent ?? '');
          out.push({ ch, b, start: at, text });
          at += text.length + 1;
        });
      }
      if (!off) setBlocks(out);
    })();
    return () => {
      off = true;
    };
  }, [count, chapterHtml]);

  useEffect(() => {
    if (!audio) return;
    let off = false;
    const s = audioStore.get();
    if (s.queue[s.index]?.id !== audio.id) playQueue([audio]);
    else if (!s.playing) audioCmd({ type: 'toggle' });
    getStream(audio.id, { native: true })
      .then((x) => !off && setStream(x))
      .catch((e: Error) => !off && toast(e.message, 'err'));
    return () => {
      off = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audio?.id]);

  const duration = stream?.duration || audio?.duration || 0;
  const anchors = useMemo<Anchor[]>(() => {
    if (!blocks?.length || !stream || !duration) return [];
    const base = chapterAnchors(blocks, (stream.chapters ?? []).map((c) => ({ start: c.start, title: c.title ?? '' })), duration);
    return merge(base, pair?.anchors ?? []);
  }, [blocks, stream, duration, pair?.anchors]);

  useEffect(() => {
    if (!mine || !blocks || !anchors.length || position < 1) return;
    const b = blockAt(blocks, textAt(anchors, position));
    setSpot((s) => (b && (s?.ch !== b.ch || s.b !== b.b) ? { ch: b.ch, b: b.b } : s));
  }, [mine, blocks, anchors, position]);
  useSaid(scroller, spot, goTo);

  const learn = (a: Anchor) => {
    const p = pairsStore.get()[refId];
    if (p) savePair(refId, { ...p, anchors: addAnchor(p.anchors, a) });
  };
  const topBlock = (): Block | undefined => blocks?.find((x) => x.ch === page && x.b === firstVisible(scroller.current, page));

  /* --------------------------------------------------- Recalage à l'écoute */
  const state = useRef({ anchors, blocks, stream });
  state.current = { anchors, blocks, stream };
  const [listening, setListening] = useState(false);
  const ready = mine && !!blocks?.length && !!stream?.url && anchors.length > 0;
  /** Écoute une quinzaine de secondes et cherche ces mots dans le texte */
  const listen = async (loud: boolean): Promise<void> => {
    const { anchors: l, blocks: bl, stream: st } = state.current;
    if (!bl || !st?.url || !earReady()) return;
    const lang = voiceLang((await langOf()) ?? '');
    if (!(await Ear.voices().catch(() => ({ list: [] as string[] }))).list.includes(lang)) {
      if (loud) toast(tr("Pour cela, l'app doit connaître la langue du livre : ouvre une vidéo, Sous-titres, Créer des sous-titres à l'écoute, et télécharge-la une fois."), 'info', undefined, 8000);
      return;
    }
    setListening(true);
    const from = Math.max(0, audioStore.get().position - 2);
    const part = [...((st.extra?.parts as { url: string; start: number }[] | undefined) ?? [])].reverse().find((p) => p.start <= from);
    const offset = part?.start ?? 0;
    const heard: HeardWord[] = [];
    let first = 0;
    let sub: { remove: () => Promise<void> } | undefined;
    const found = await new Promise<number | null>((ok) => {
      const end = window.setTimeout(() => ok(null), 45_000);
      const check = (over: boolean) => {
        const text = findSpoken(bl, heard.map((w) => w.word), textAt(l, from), 12_000 + textAt(l, duration) * 0.04);
        if (text === null && !over && heard.length < 60) return;
        window.clearTimeout(end);
        ok(text);
      };
      void Ear.addListener('words', (e) => {
        if (e.over) return check(true);
        if (!heard.length && e.words?.length) first = (e.from ?? 0) + e.words[0].start;
        heard.push(...(e.words ?? []));
        if (heard.length >= 10) check(false);
      }).then((h) => (sub = h));
      Ear.listen({ url: part?.url ?? st.url!, kind: 'direct', headers: (st.extra?.headers as Record<string, string> | undefined) ?? {}, track: 0, lang, startMs: Math.round((from - offset) * 1000) }).catch(() => ok(null));
    });
    void sub?.remove();
    void Ear.hush().catch(() => {});
    setListening(false);
    if (found !== null) learn({ t: offset + first, p: found });
    if (loud) toast(found !== null ? tr("Texte recalé sur la voix") : tr("Passage non reconnu : réessaie un peu plus loin, ou place la page toi-même"), found !== null ? 'ok' : 'info');
  };
  const listenRef = useRef(listen);
  listenRef.current = listen;
  // Au départ, puis toutes les cinq minutes : la position est vérifiée toute seule
  useEffect(() => {
    if (!ready || !playing) return;
    const go = () => void listenRef.current(false).catch(() => setListening(false));
    const t = window.setTimeout(go, 4000);
    const i = window.setInterval(go, 300_000);
    return () => {
      window.clearTimeout(t);
      window.clearInterval(i);
    };
  }, [ready, playing]);
  useEffect(() => () => void (earReady() && Ear.hush().catch(() => {})), []);

  if (!pair)
    return (
      <Sheet over onClose={onClose} label={tr("Lire et écouter")}>
        <div className="sheet-title">{tr("Quel livre audio ?")}</div>
        {!choices && <div className="found-row muted" style={{ margin: '6px 18px' }}><div className="spinner sm" /> {tr("Recherche…")}</div>}
        {choices?.length === 0 && <p className="muted" style={{ padding: '0 20px 20px' }}>{tr("Aucun livre audio de ce titre dans tes sources. Il en faut un, par exemple sur Audiobookshelf.")}</p>}
        {choices?.map((c) => <SheetItem key={c.id} icon={<Icon name="headphones" />} label={c.title} right={c.artist} onClick={() => savePair(refId, { audio: c, anchors: [], at: 0 })} />)}
      </Sheet>
    );
  return (
    <>
      {createPortal(
        <div className={`rd-voice ${raised ? 'raised' : ''}`} role="toolbar" aria-label={tr("Lire et écouter")} onClick={(e) => e.stopPropagation()}>
          <button onClick={() => audioCmd({ type: 'seekBy', by: -15 })} aria-label={tr("Reculer de {0} s", [15])}><Icon name="rotate-ccw" size={21} /></button>
          <button className="main" onClick={() => audioCmd({ type: 'toggle' })} aria-label={playing ? tr("Pause") : tr("Lecture")}><Icon name={playing && mine ? 'pause' : 'play'} size={24} /></button>
          <button className="txt" onClick={() => setFix(true)}>{!ready || listening ? <div className="spinner sm" /> : tr("Recaler")}</button>
          <button onClick={() => { if (playing && mine) audioCmd({ type: 'toggle' }); onClose(); }} aria-label={tr("Fermer")}><Icon name="x" size={20} /></button>
        </div>, document.body)}
      {fix && (
        <Sheet over onClose={() => setFix(false)} label={tr("Recaler")}>
          <div className="sheet-title">{audio?.title}</div>
          <SheetItem icon={<Icon name="headphones" />} label={tr("Écouter à partir du haut de la page")} onClick={() => { const b = topBlock(); if (b && anchors.length) audioCmd({ type: 'seek', to: timeAt(anchors, b.start) }); setFix(false); }} />
          <SheetItem icon={<Icon name="check" />} label={tr("La voix lit le haut de la page")} onClick={() => { const b = topBlock(); if (b) learn({ t: audioStore.get().position, p: b.start }); setFix(false); }} />
          {earReady() && <SheetItem icon={<Icon name="mic" />} label={tr("Retrouver le passage à l'écoute")} onClick={() => { setFix(false); void listen(true).catch(() => setListening(false)); }} />}
          <SheetItem icon={<Icon name="refresh" />} label={tr("Choisir un autre livre audio")} onClick={() => { setFix(false); pairsStore.set((all) => { const { [refId]: _, ...rest } = all; return rest; }); }} />
        </Sheet>
      )}
    </>
  );
}
