import { useEffect, useRef, useState } from 'react';
import { getStream } from '../direct/engine';
import { makeQuestions, pointsFor, quizPool, type Question, type QuizKind } from '../lib/quiz';
import { audioStore, playQueue } from '../player/audioStore';
import { haptic } from '../lib/theme';
import { tr } from '../i18n';
import { TopBar } from '../ui/Layout';
import { Icon } from '../ui/icons';
import { Img } from '../ui/Img';
import { toast } from '../ui/toast';

const COLORS = ['#7c5cff', '#ff5f8f', '#1fbf8f', '#f5a623', '#2fb5ff', '#e0484d'];
const TIME = 20;
type Step = 'setup' | 'play' | 'reveal' | 'end';

/** Quiz musical avec sa propre musique : le premier qui touche sa couleur répond */
export default function QuizPage() {
  const [names, setNames] = useState<string[]>(['', '']);
  const [kind, setKind] = useState<QuizKind>('title');
  const [count, setCount] = useState(10);
  const [step, setStep] = useState<Step>('setup');
  const [busy, setBusy] = useState(false);
  const [qs, setQs] = useState<Question[]>([]);
  const [i, setI] = useState(0);
  const [scores, setScores] = useState<number[]>([]);
  /** Joueur qui a la main, et ceux qui se sont trompés sur ce titre */
  const [who, setWho] = useState<number | null>(null);
  const [out, setOut] = useState<number[]>([]);
  const [left, setLeft] = useState(TIME);
  const [ready, setReady] = useState(false);
  const [last, setLast] = useState<{ who: number; pts: number } | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const buzzed = useRef(0);
  const q = qs[i];
  const players = names.length;
  const label = (n: number) => names[n].trim() || tr("Joueur {0}", [n + 1]);

  useEffect(() => () => {
    audio.current?.pause();
    audio.current = null;
  }, []);

  // Extrait du titre en cours ; un titre illisible est passé
  useEffect(() => {
    if (step !== 'play' || !q) return;
    let off = false;
    setReady(false);
    const a = (audio.current ??= new Audio());
    const next = () => !off && advance();
    const started = () => !off && setReady(true);
    const guard = window.setTimeout(next, 15000);
    a.addEventListener('playing', started);
    a.addEventListener('error', next);
    void getStream(q.track.id).then((s) => {
      if (off) return;
      if (!s.url || s.kind === 'hls') return next();
      a.src = s.url;
      a.addEventListener('loadedmetadata', () => {
        if (q.at && q.at < (a.duration || 0) - 25) a.currentTime = q.at;
      }, { once: true });
      void a.play().catch(() => {});
    }).catch(next);
    const ok = () => window.clearTimeout(guard);
    a.addEventListener('playing', ok, { once: true });
    return () => {
      off = true;
      window.clearTimeout(guard);
      a.removeEventListener('playing', started);
      a.removeEventListener('playing', ok);
      a.removeEventListener('error', next);
      a.pause();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i, step === 'play']);

  // Compte à rebours, arrêté pendant qu'un joueur répond
  useEffect(() => {
    if (step !== 'play' || !ready || (who !== null && players > 1)) return;
    const t = window.setInterval(() => setLeft((l) => Math.max(0, l - 0.1)), 100);
    return () => window.clearInterval(t);
  }, [step, ready, who, players]);
  useEffect(() => {
    if (step === 'play' && left <= 0) reveal(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left, step]);

  const start = async () => {
    setBusy(true);
    audioStore.set((s) => ({ ...s, playing: false }));
    // Débloque le son : la lecture doit partir d'un appui
    audio.current = new Audio();
    void audio.current.play().catch(() => {});
    try {
      const list = makeQuestions(await quizPool(), kind, count);
      if (!list.length) return toast(tr("Pas assez de titres dans ta musique pour un quiz"), 'info');
      setQs(list);
      setI(0);
      setScores(names.map(() => 0));
      open();
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };
  const open = () => {
    setWho(players === 1 ? 0 : null);
    setOut([]);
    setLast(null);
    setLeft(TIME);
    setStep('play');
  };
  const reveal = (l: { who: number; pts: number } | null) => {
    setLast(l);
    setStep('reveal');
  };
  const advance = () => {
    if (i + 1 >= qs.length) return setStep('end');
    setI(i + 1);
    open();
  };
  const buzz = (n: number) => {
    if (who !== null || out.includes(n) || !ready) return;
    haptic(20);
    audio.current?.pause();
    buzzed.current = Date.now();
    setWho(n);
  };
  const answer = (c: number) => {
    // Le doigt qui vient de buzzer ne répond pas en se relevant
    if (who === null || Date.now() - buzzed.current < 300) return;
    const right = c === q.answer;
    const pts = pointsFor(right, TIME - left, TIME);
    haptic(right ? 20 : 8);
    setScores((s) => s.map((x, n) => (n === who ? Math.max(0, x + pts) : x)));
    if (right || out.length + 1 >= players) return reveal({ who, pts });
    // Mauvaise réponse : la musique reprend pour les autres
    setOut((o) => [...o, who]);
    setWho(null);
    void audio.current?.play().catch(() => {});
  };
  const rank = scores.map((s, n) => ({ s, n })).sort((a, b) => b.s - a.s);

  return (
    <div className="page quiz">
      <TopBar back title={tr("Quiz musical")} />
      {step === 'setup' && (
        <>
          <h1 className="page-title">{tr("Quiz musical")}</h1>
          <p className="page-sub">{tr("Un extrait de ta propre musique, quatre réponses. À plusieurs, le premier qui touche sa couleur répond.")}</p>
          <div className="chip-row" style={{ marginTop: 16 }}>
            {(['title', 'artist'] as const).map((k) => <button key={k} className={`chip ${kind === k ? 'active' : ''}`} onClick={() => setKind(k)}>{k === 'title' ? tr("Trouver le titre") : tr("Trouver l'artiste")}</button>)}
          </div>
          <div className="chip-row" style={{ marginTop: 10 }}>
            {[5, 10, 20].map((n) => <button key={n} className={`chip ${count === n ? 'active' : ''}`} onClick={() => setCount(n)}>{tr("{0} titres", [n])}</button>)}
          </div>
          <div className="form stack">
            {names.map((n, k) => (
              <div key={k} className="quiz-name">
                <span style={{ background: COLORS[k] }} />
                <input value={n} maxLength={16} placeholder={tr("Joueur {0}", [k + 1])} aria-label={tr("Joueur {0}", [k + 1])} onChange={(e) => setNames((l) => l.map((x, j) => (j === k ? e.target.value : x)))} />
                {players > 1 && <button className="icon-btn" onClick={() => setNames((l) => l.filter((_, j) => j !== k))} aria-label={tr("Retirer")}><Icon name="x" size={18} /></button>}
              </div>
            ))}
            {players < COLORS.length && <button className="btn btn-soft" onClick={() => setNames((l) => [...l, ''])}><Icon name="plus" size={18} /> {tr("Ajouter un joueur")}</button>}
            <button className="btn btn-accent" disabled={busy} onClick={() => void start()}>{busy ? <div className="spinner sm" /> : <Icon name="play" size={18} />} {tr("Commencer")}</button>
          </div>
        </>
      )}
      {(step === 'play' || step === 'reveal') && q && (
        <div className="quiz-game">
          <div className="quiz-top"><b>{i + 1} / {qs.length}</b><div className="quiz-bar"><div style={{ width: `${(left / TIME) * 100}%` }} /></div></div>
          {step === 'play' ? (
            <>
              <div className="quiz-disc">{ready ? <Icon name="disc" size={84} /> : <div className="spinner" />}</div>
              <h2>{who !== null && players > 1 ? tr("À {0} de répondre !", [label(who)]) : kind === 'title' ? tr("Quel est ce titre ?") : tr("Qui chante ?")}</h2>
              {who !== null ? (
                <div key="choices" className="quiz-choices">{q.choices.map((c, n) => <button key={n} className="btn btn-soft" autoFocus={!n} onClick={() => answer(n)}>{c}</button>)}</div>
              ) : (
                <div key="buzz" className="quiz-buzz">{names.map((_, n) => <button key={n} disabled={out.includes(n) || !ready} style={{ background: COLORS[n] }} onPointerDown={() => buzz(n)} onClick={() => buzz(n)}>{label(n)}<small>{scores[n]}</small></button>)}</div>
              )}
            </>
          ) : (
            <>
              <div className="quiz-disc"><Img src={q.track.poster} fallback={<Icon name="music" size={60} />} /></div>
              <h2>{q.track.title}</h2>
              <p className="muted">{q.track.artist}</p>
              <p style={{ color: last && last.pts > 0 ? 'var(--ok, #1fbf8f)' : undefined, fontWeight: 700 }}>{last ? (players > 1 ? `${label(last.who)} : ` : '') + (last.pts > 0 ? tr("bravo, +{0}", [last.pts]) : tr("raté, {0}", [last.pts])) : tr("Personne n'a trouvé")}</p>
              <button className="btn btn-accent" autoFocus onClick={advance}>{i + 1 >= qs.length ? tr("Voir les scores") : tr("Titre suivant")}</button>
            </>
          )}
        </div>
      )}
      {step === 'end' && (
        <div className="quiz-game">
          <Icon name="star" size={54} />
          <h2>{players > 1 ? tr("{0} gagne !", [label(rank[0].n)]) : tr("{0} points", [scores[0]])}</h2>
          {players > 1 && <div className="list" style={{ width: '100%' }}>{rank.map((r, k) => <div key={r.n} className="list-item quiz-name"><b>{k + 1}</b><span style={{ background: COLORS[r.n] }} /><div className="list-body"><div className="list-title">{label(r.n)}</div></div><b>{r.s}</b></div>)}</div>}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
            <button className="btn btn-accent" autoFocus onClick={() => void start()}><Icon name="refresh" size={18} /> {tr("Rejouer")}</button>
            <button className="btn btn-soft" onClick={() => playQueue(qs.map((x) => x.track))}><Icon name="music" size={18} /> {tr("Écouter les titres du quiz")}</button>
          </div>
        </div>
      )}
    </div>
  );
}
