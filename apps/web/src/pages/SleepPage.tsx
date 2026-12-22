import { useEffect, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { getItem } from '../direct/engine';
import { bedtimeIdeas, bedtimePrefs, playSound, startStory } from '../lib/bedtime';
import { SOUNDS, type SoundId } from '../lib/sounds';
import { useStore } from '../lib/store';
import { back } from '../lib/router';
import { audioStore, closeAudio, sleepStore } from '../player/audioStore';
import { locale, tr } from '../i18n';
import { TopBar } from '../ui/Layout';
import { Icon } from '../ui/icons';
import { Img } from '../ui/Img';
import { Sheet, SheetItem } from '../ui/Sheet';
import { toast } from '../ui/toast';

const TIMES = [15, 30, 45, 60, 120, 0];

/** Pour dormir : sons d'ambiance avec minuterie, et histoire du soir */
export default function SleepPage({ refId }: { refId?: string }) {
  const [mins, setMins] = useState(30);
  const now = useStore(audioStore, (s) => (s.playing ? s.queue[s.index]?.id : undefined));
  const until = useStore(sleepStore);
  const [ideas] = useState(bedtimeIdeas);
  const [story, setStory] = useState<MediaItem | null>(null);
  useEffect(() => {
    if (refId) void getItem(refId).then(setStory).catch(() => {});
  }, [refId]);
  const pick = (id: SoundId) => (now === `sound:${id}` ? closeAudio() : playSound(id, mins));
  return (
    <div className="page">
      <TopBar back title={tr("Pour dormir")} />
      <h1 className="page-title">{tr("Pour dormir")}</h1>
      <p className="page-sub">{tr("Des sons fabriqués sur l'appareil, sans connexion, même écran éteint.")}</p>
      <div className="chip-row" style={{ margin: '14px 0' }}>
        {TIMES.map((m) => (
          <button key={m} className={`chip ${mins === m ? 'active' : ''}`} onClick={() => { setMins(m); if (now?.startsWith('sound:')) sleepStore.set(m ? Date.now() + m * 60000 : null); }}>{m ? tr("{0} min", [m]) : tr("Sans fin")}</button>
        ))}
      </div>
      <div className="lib-tiles">
        {SOUNDS.map((s) => {
          const on = now === `sound:${s.id}`;
          return (
            <button key={s.id} className={`lib-tile ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => pick(s.id)}>
              <div className="glow" style={{ background: s.color }} />
              <span className="ico" style={{ background: s.color }}><Icon name={on ? 'pause' : 'play'} size={20} /></span>
              <div><div className="n">{s.name}</div><div className="c">{on ? (typeof until === 'number' ? tr("Jusqu'à {0}", [new Date(until).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })]) : tr("En boucle")) : ' '}</div></div>
            </button>
          );
        })}
      </div>
      <section className="section">
        <div className="section-head"><h2 className="section-title"><span>{tr("Histoire du soir")}</span></h2></div>
        <p className="page-sub">{tr("Un seul épisode ou un livre audio, puis un son d'ambiance, puis tout s'éteint doucement.")}</p>
        {!ideas.length && <p className="page-sub" style={{ marginTop: 10 }}>{tr("Depuis n'importe quelle fiche : appui long, puis « Histoire du soir ».")}</p>}
        <div className="list" style={{ marginTop: 10 }}>
          {ideas.map((i) => (
            <button key={i.id} className="list-item" onClick={() => setStory(i)}>
              <div className="list-thumb sq"><Img src={i.poster ?? i.thumb} fallback={<Icon name={i.type === 'book' ? 'headphones' : i.type === 'podcast' ? 'podcast' : 'tv'} size={18} />} /></div>
              <div className="list-body"><div className="list-title">{i.seriesTitle ?? i.title}</div><div className="list-sub">{i.seriesTitle ? i.title : i.artist}</div></div>
            </button>
          ))}
        </div>
      </section>
      {story && <StorySheet it={story} onClose={() => setStory(null)} />}
    </div>
  );
}

function StorySheet({ it, onClose }: { it: MediaItem; onClose: () => void }) {
  const p = useStore(bedtimePrefs);
  const [busy, setBusy] = useState(false);
  const audio = it.type === 'book' || it.type === 'podcast' || !!it.extra?.podcast || !!it.extra?.isAudio;
  const go = () => {
    setBusy(true);
    startStory(it).then(onClose).catch((e: Error) => {
      setBusy(false);
      toast(e.message, 'err');
    });
  };
  return (
    <Sheet onClose={onClose} label={tr("Histoire du soir")}>
      <div className="sheet-title">{it.seriesTitle ?? it.title}</div>
      {audio && (
        <>
          <p className="page-sub">{tr("Arrêter l'histoire après")}</p>
          <div className="chip-row" style={{ margin: '8px 0 14px' }}>{[10, 20, 30, 45, 60, 0].map((m) => <button key={m} className={`chip ${p.stop === m ? 'active' : ''}`} onClick={() => bedtimePrefs.set((x) => ({ ...x, stop: m }))}>{m ? tr("{0} min", [m]) : tr("À la fin")}</button>)}</div>
        </>
      )}
      <p className="page-sub">{tr("Ensuite")}</p>
      <div className="chip-row" style={{ margin: '8px 0 14px' }}>
        <button className={`chip ${!p.sound ? 'active' : ''}`} onClick={() => bedtimePrefs.set((x) => ({ ...x, sound: '' }))}>{tr("Le silence")}</button>
        {SOUNDS.map((s) => <button key={s.id} className={`chip ${p.sound === s.id ? 'active' : ''}`} onClick={() => bedtimePrefs.set((x) => ({ ...x, sound: s.id }))}>{s.name}</button>)}
      </div>
      {p.sound && <div className="chip-row" style={{ margin: '0 0 14px' }}>{[10, 20, 30, 60].map((m) => <button key={m} className={`chip ${p.minutes === m ? 'active' : ''}`} onClick={() => bedtimePrefs.set((x) => ({ ...x, minutes: m }))}>{tr("{0} min", [m])}</button>)}</div>}
      <SheetItem icon={busy ? <div className="spinner sm" /> : <Icon name="moon" />} label={tr("Raconter l'histoire")} onClick={go} />
    </Sheet>
  );
}

/** Écran noir de fin d'histoire : rien n'éclaire la chambre, et l'écran s'éteint tout seul */
export function NightPage() {
  return <button className="night" autoFocus onClick={() => back()} aria-label={tr("Rallumer")}><Icon name="moon" size={26} /><span>{tr("Bonne nuit")}</span></button>;
}
