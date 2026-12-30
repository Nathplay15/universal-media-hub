import { useMemo, useRef, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { catalog } from '../lib/catalog';
import { byVotes, findWish, wishesStore } from '../lib/wishes';
import { groupVersions } from '../lib/dupes';
import { playItem } from '../lib/actions';
import { haptic } from '../lib/theme';
import { fmtDuration } from '../lib/format';
import { navigate, routes } from '../lib/router';
import { Card } from '../ui/Card';
import { TopBar } from '../ui/Layout';
import { Empty } from '../ui/Empty';
import { Icon } from '../ui/icons';
import { Img } from '../ui/Img';
import { toast } from '../ui/toast';
import { tr } from '../i18n';

const DECK = 20;
type Step = 'setup' | 'pass' | 'swipe' | 'result';

/** « On regarde quoi ? » : chacun fait défiler les mêmes affiches, l'app garde celles qui plaisent aux deux */
export default function ChoosePage({ wishes = false }: { wishes?: boolean }) {
  const [people, setPeople] = useState(2);
  const [kind, setKind] = useState<'movie' | 'show'>('movie');
  const [max, setMax] = useState(0);
  const [fresh, setFresh] = useState(true);
  const [step, setStep] = useState<Step>('setup');
  const [busy, setBusy] = useState(false);
  const [deck, setDeck] = useState<MediaItem[]>([]);
  const [who, setWho] = useState(0);
  const [i, setI] = useState(0);
  const [likes, setLikes] = useState<Set<string>[]>([new Set(), new Set()]);

  const begin = (cards: MediaItem[]) => {
    setDeck(cards);
    setLikes(Array.from({ length: people }, () => new Set<string>()));
    setWho(0);
    setI(0);
    setStep('pass');
  };
  const start = async () => {
    setBusy(true);
    try {
      if (wishes) {
        // Les envies de la famille, chacune retrouvée chez le profil en cours
        const found = (await Promise.all(byVotes(wishesStore.get()).slice(0, DECK).map((w) => findWish(w).catch(() => undefined)))).filter((x): x is MediaItem => !!x);
        if (found.length < 2) return toast(tr("Il faut au moins deux envies présentes sur tes serveurs"), 'info');
        return begin(found);
      }
      const pool = groupVersions((await catalog()).filter((x) => x.type === kind && x.poster && (!fresh || !x.watched) && (!max || (!!x.duration && x.duration <= max * 60))));
      if (pool.length < 3) return toast(tr("Pas assez de titres avec ces choix"), 'info');
      for (let a = pool.length - 1; a > 0; a--) {
        const b = Math.floor(Math.random() * (a + 1));
        [pool[a], pool[b]] = [pool[b], pool[a]];
      }
      begin(pool.slice(0, DECK));
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };
  const answer = (yes: boolean) => {
    haptic(yes ? 14 : 6);
    if (yes) setLikes((l) => l.map((s, n) => (n === who ? new Set([...s, deck[i].id]) : s)));
    if (i + 1 < deck.length) return setI(i + 1);
    setI(0);
    if (who + 1 < people) {
      setWho(who + 1);
      setStep('pass');
    } else setStep('result');
  };
  const count = (d: MediaItem) => likes.filter((l) => l.has(d.id)).length;
  const both = useMemo(() => deck.filter((d) => count(d) === likes.length), [deck, likes]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Le reste, les plus demandés d'abord */
  const one = useMemo(() => deck.filter((d) => count(d) > 0 && count(d) < likes.length).sort((a, b) => count(b) - count(a)), [deck, likes]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="page choose">
      <TopBar back title={tr("On regarde quoi ?")} />
      {step === 'setup' && (
        <div className="choose-setup">
          <h1 className="page-title">{tr("On regarde quoi ?")}</h1>
          <p className="page-sub">{wishes ? tr("Chacun son tour vote sur les envies de la famille : à droite si ça tente ce soir, à gauche sinon.") : tr("Chacun son tour, faites défiler les mêmes affiches : à droite si ça tente, à gauche sinon. À la fin, il ne reste que ce qui plaît à tout le monde.")}</p>
          <div className="chip-row" style={{ marginTop: 18 }} role="group" aria-label={tr("Combien êtes-vous ?")}>
            {[2, 3, 4, 5, 6].map((n) => <button key={n} className={`chip ${people === n ? 'active' : ''}`} aria-pressed={people === n} onClick={() => setPeople(n)}><Icon name="users" size={14} /> {n}</button>)}
          </div>
          {!wishes && <div className="chip-row" style={{ marginTop: 10 }}>
            {(['movie', 'show'] as const).map((k) => <button key={k} className={`chip ${kind === k ? 'active' : ''}`} onClick={() => setKind(k)}>{k === 'movie' ? tr("Films") : tr("Séries")}</button>)}
            <button className={`chip ${fresh ? 'active' : ''}`} aria-pressed={fresh} onClick={() => setFresh(!fresh)}>{fresh && <Icon name="check" size={14} />} {tr("Non vus")}</button>
          </div>}
          {!wishes && kind === 'movie' && (
            <div className="chip-row" style={{ marginTop: 10 }}>
              {[0, 90, 120, 150].map((m) => <button key={m} className={`chip ${max === m ? 'active' : ''}`} onClick={() => setMax(m)}>{m ? tr("moins de {0}", [fmtDuration(m * 60)]) : tr("Toutes les durées")}</button>)}
            </div>
          )}
          <div style={{ padding: '26px var(--pad)' }}><button className="btn btn-accent" disabled={busy} onClick={() => void start()}>{busy ? <div className="spinner sm" /> : <Icon name="play" size={18} />} {tr("Commencer")}</button></div>
        </div>
      )}
      {step === 'pass' && (
        <div className="choose-pass">
          <Icon name="user" size={44} />
          <h2>{people > 2 ? tr("Personne {0} sur {1}", [who + 1, people]) : who === 0 ? tr("Première personne") : tr("À l'autre personne !")}</h2>
          <p className="muted">{who === 0 ? tr("{0} affiches à faire défiler. Ne montre pas tes choix !", [deck.length]) : tr("Passe-lui l'appareil : ce sont les mêmes affiches.")}</p>
          <button className="btn btn-accent" autoFocus onClick={() => setStep('swipe')}>{tr("C'est moi")}</button>
        </div>
      )}
      {step === 'swipe' && deck[i] && <Swipe key={`${who}${deck[i].id}`} it={deck[i]} next={deck[i + 1]} n={`${i + 1} / ${deck.length}`} onAnswer={answer} />}
      {step === 'result' && (
        <>
          <h1 className="page-title">{both.length ? tr("Vous êtes d'accord !") : tr("Aucun accord cette fois")}</h1>
          {both.length ? (
            <>
              <div className="grid" style={{ marginTop: 14 }}>{both.map((it) => <Card key={it.id} it={it} shape="poster" onPress={() => navigate(routes.item(it.id))} />)}</div>
              <div style={{ padding: '18px var(--pad)', display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                {both.every((x) => x.type === 'movie') && <button className="btn btn-accent" onClick={() => void playItem(both[Math.floor(Math.random() * both.length)])}><Icon name="shuffle" size={18} /> {both.length > 1 ? tr("Lancer l'un d'eux au hasard") : tr("Lancer")}</button>}
                <button className="btn btn-soft" onClick={() => void start()}><Icon name="refresh" size={18} /> {tr("Recommencer")}</button>
              </div>
            </>
          ) : (
            <Empty icon="heart" title={tr("Rien en commun")} text={wishes ? tr("Personne n'est tombé d'accord : regardez les plus demandés ci-dessous.") : tr("Refaites un tour : les affiches changent à chaque fois.")}><button className="btn btn-accent" onClick={() => void start()}><Icon name="refresh" size={18} /> {tr("Recommencer")}</button></Empty>
          )}
          {one.length > 0 && (
            <section className="section">
              <div className="section-head"><h2 className="section-title"><span>{people > 2 ? tr("Les plus demandés") : tr("L'un de vous a dit oui")}</span></h2></div>
              <div className="grid">{one.map((it) => <Card key={it.id} it={it} shape="poster" onPress={() => navigate(routes.item(it.id))} />)}</div>
            </section>
          )}
        </>
      )}
      <div style={{ height: 30 }} />
    </div>
  );
}

/** Une affiche à glisser ; les boutons (et les flèches de la télécommande) font la même chose */
function Swipe({ it, next, n, onAnswer }: { it: MediaItem; next?: MediaItem; n: string; onAnswer: (yes: boolean) => void }) {
  const [dx, setDx] = useState(0);
  const [gone, setGone] = useState(0);
  const from = useRef<number | null>(null);
  const done = useRef(false);
  const go = (yes: boolean) => {
    if (done.current) return;
    done.current = true;
    setGone(yes ? 1 : -1);
    window.setTimeout(() => onAnswer(yes), 190);
  };
  const end = () => {
    if (from.current === null) return;
    from.current = null;
    if (Math.abs(dx) > 90) go(dx > 0);
    else setDx(0);
  };
  const x = gone ? gone * 600 : dx;
  return (
    <div className="choose-swipe">
      <div className="muted">{n}</div>
      <div className="swipe-stack">
        {next && <div className="swipe-card under"><Img src={next.poster} alt="" /></div>}
        <div
          className="swipe-card"
          style={{ transform: `translateX(${x}px) rotate(${x / 22}deg)`, transition: from.current === null ? 'transform .19s ease-out' : 'none' }}
          onPointerDown={(e) => { from.current = e.clientX; e.currentTarget.setPointerCapture(e.pointerId); }}
          onPointerMove={(e) => from.current !== null && setDx(e.clientX - from.current)}
          onPointerUp={end}
          onPointerCancel={end}
        >
          <Img src={it.poster} alt={it.title} eager />
          <span className="swipe-mark yes" style={{ opacity: Math.max(0, Math.min(1, x / 90)) }}><Icon name="heart-fill" size={40} /></span>
          <span className="swipe-mark no" style={{ opacity: Math.max(0, Math.min(1, -x / 90)) }}><Icon name="x" size={44} /></span>
        </div>
      </div>
      <div className="swipe-info">
        <b>{it.title}</b>
        <small>{[it.year, it.duration ? fmtDuration(it.duration) : '', it.genres?.slice(0, 2).join(', '), it.rating ? `★ ${it.rating.toFixed(1)}` : ''].filter(Boolean).join(' · ')}</small>
        {it.overview && <p>{it.overview}</p>}
      </div>
      <div className="swipe-btns">
        <button className="icon-btn no" onClick={() => go(false)} aria-label={tr("Non")}><Icon name="x" size={28} /></button>
        <button className="icon-btn yes" onClick={() => go(true)} aria-label={tr("Oui")}><Icon name="heart-fill" size={26} /></button>
      </div>
    </div>
  );
}
