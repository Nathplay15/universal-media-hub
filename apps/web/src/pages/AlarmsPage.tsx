import { useEffect, useRef, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { getItem, homeRows, search } from '../direct/engine';
import { historyStore, useStore } from '../lib/store';
import { alarmsAvailable, alarmStore, dayName, daysText, loadAlarms, musicPlaylists, nextRing, putAlarm, saveAlarms, type WakeAlarm } from '../lib/alarms';
import { Alarm } from '../plugins';
import { locale, tr } from '../i18n';
import { TopBar } from '../ui/Layout';
import { Empty, Notice } from '../ui/Empty';
import { Sheet } from '../ui/Sheet';
import { Icon } from '../ui/icons';
import { Img } from '../ui/Img';
import { toast } from '../ui/toast';

const hm = (a: { hour: number; minute: number }) => `${String(a.hour).padStart(2, '0')}:${String(a.minute).padStart(2, '0')}`;
const fits = (it: MediaItem) => !!it.extra?.radio || it.type === 'playlist' || it.type === 'album';

/** Réveil avec une radio ou une playlist */
export default function AlarmsPage({ withRef }: { withRef?: string }) {
  const { list, exact } = useStore(alarmStore);
  const [edit, setEdit] = useState<WakeAlarm | 'new' | null>(null);
  const [given, setGiven] = useState<MediaItem | null>(null);
  useEffect(() => {
    void loadAlarms().catch(() => {});
    // Retour de la page Android des autorisations
    const on = () => !document.hidden && void loadAlarms().catch(() => {});
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  useEffect(() => {
    if (withRef) void getItem(withRef).then((i) => { if (i) { setGiven(i); setEdit('new'); } }).catch(() => {});
  }, [withRef]);
  const fail = (e: Error) => toast(e.message, 'err');
  return (
    <div className="page">
      <TopBar back title={tr("Réveil")} />
      <h1 className="page-title">{tr("Réveil")}</h1>
      <p className="page-sub">{tr("Une radio ou une playlist pour se réveiller, app fermée et écran éteint. Sans réseau, c'est la sonnerie du téléphone.")}</p>
      {!alarmsAvailable() ? <Empty icon="clock" title={tr("App Android nécessaire")} /> : (
        <>
          {!exact && <Notice>{tr("Android n'autorise pas encore l'app à sonner à l'heure pile.")} <button className="btn btn-soft btn-sm" onClick={() => void Alarm.allow()}>{tr("Autoriser")}</button></Notice>}
          <div className="list">
            {list.map((a) => (
              <div key={a.id} className={`alarm ${a.on ? '' : 'off'}`}>
                <button className="alarm-main" onClick={() => setEdit(a)}>
                  <b>{hm(a)}</b>
                  <span>{daysText(a.days)} · {a.title}</span>
                </button>
                <button className={`switch ${a.on ? 'on' : ''}`} role="switch" aria-checked={a.on} aria-label={tr("Réveil de {0}", [hm(a)])} onClick={() => void saveAlarms(list.map((x) => (x.id === a.id ? { ...x, on: !x.on } : x))).catch(fail)} />
              </div>
            ))}
          </div>
          {!list.length && <Empty icon="clock" title={tr("Aucun réveil")} />}
          <div className="center" style={{ padding: 20 }}><button className="btn btn-accent" onClick={() => { setGiven(null); setEdit('new'); }}><Icon name="plus" size={18} /> {tr("Ajouter un réveil")}</button></div>
          {edit && <EditSheet alarm={edit === 'new' ? null : edit} given={given} onClose={() => setEdit(null)} />}
        </>
      )}
    </div>
  );
}

function EditSheet({ alarm, given, onClose }: { alarm: WakeAlarm | null; given: MediaItem | null; onClose: () => void }) {
  const [time, setTime] = useState(alarm ? hm(alarm) : '07:00');
  const [days, setDays] = useState<number[]>(alarm?.days ?? []);
  const [sound, setSound] = useState<MediaItem | null>(given ?? (alarm ? { id: alarm.ref, provider: alarm.ref.split(':')[0], type: alarm.radio ? 'track' : 'playlist', title: alarm.title, poster: alarm.poster, extra: alarm.radio ? { radio: true } : undefined } : null));
  const [q, setQ] = useState('');
  const [found, setFound] = useState<MediaItem[]>([]);
  const [busy, setBusy] = useState(false);
  const history = useStore(historyStore);
  const wanted = useRef('');
  // Propositions : radios et playlists écoutées, puis celles de l'accueil
  const [home, setHome] = useState<MediaItem[]>([]);
  const [lists, setLists] = useState<MediaItem[]>([]);
  useEffect(() => {
    void homeRows().then((r) => setHome(r.flatMap((x) => x.items).filter(fits))).catch(() => {});
    void musicPlaylists().then(setLists).catch(() => {});
  }, []);
  useEffect(() => {
    wanted.current = q.trim();
    if (q.trim().length < 2) return setFound([]);
    const t = window.setTimeout(() => void search(q.trim(), 20, (l) => wanted.current === q.trim() && setFound(l.filter(fits))).catch(() => {}), 350);
    return () => window.clearTimeout(t);
  }, [q]);
  // L'historique ne garde pas l'étiquette « radio » : une radio y est un titre sans durée
  const recent = Object.values(history).filter((h) => h.item.type === 'track' && /^radio-/.test(h.ref) && !h.duration).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((h) => ({ ...h.item, extra: { ...h.item.extra, radio: true } }));
  const list = [...new Map((q.trim().length >= 2 ? [...lists.filter((p) => p.title.toLowerCase().includes(q.trim().toLowerCase())), ...found] : [...recent.slice(0, 4), ...lists.slice(0, 6), ...home]).map((i) => [i.id, i])).values()].slice(0, 12);
  const save = async () => {
    if (!sound) return;
    const [hour, minute] = time.split(':').map(Number);
    if (Number.isNaN(hour) || Number.isNaN(minute)) return;
    setBusy(true);
    try {
      const a = { id: alarm?.id ?? Math.max(0, ...alarmStore.get().list.map((x) => x.id)) + 1, on: true, hour, minute, days, ref: sound.id };
      await putAlarm(a, sound);
      toast(tr("Réveil {0}", [nextRing(a).toLocaleString(locale, { weekday: 'long', hour: '2-digit', minute: '2-digit' })]), 'ok');
      onClose();
    } catch (e) {
      toast((e as Error).message, 'err');
      setBusy(false);
    }
  };
  return (
    <Sheet onClose={onClose} label={tr("Réveil")} wide>
      <div className="form" style={{ margin: '6px 20px 18px' }}>
        <input className="alarm-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label={tr("Heure")} />
        <div className="alarm-days">
          {[1, 2, 3, 4, 5, 6, 0].map((d) => (
            <button key={d} className={`chip ${days.includes(d) ? 'active' : ''}`} aria-pressed={days.includes(d)} onClick={() => setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d])}>{dayName(d)}</button>
          ))}
        </div>
        <div className="field">
          <label htmlFor="f-sound">{tr("Radio ou playlist")}</label>
          {sound && <div className="alarm-sound"><Img src={sound.poster} fallback={<Icon name={sound.extra?.radio ? 'radio' : 'queue'} size={18} />} /><b>{sound.title}</b><Icon name="check" size={18} /></div>}
          <input id="f-sound" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Chercher une radio, une playlist, un album…")} />
        </div>
        <div className="alarm-picks">
          {list.map((i) => (
            <button key={i.id} className={sound?.id === i.id ? 'on' : ''} onClick={() => setSound(i)}><Img src={i.poster} fallback={<Icon name={i.extra?.radio ? 'radio' : 'queue'} size={16} />} /><span>{i.title}</span></button>
          ))}
        </div>
        <button className="btn btn-accent" disabled={!sound || busy} onClick={() => void save()}><Icon name="check" size={18} /> {tr("Enregistrer")}</button>
        {alarm && <button className="btn btn-soft" onClick={() => { void saveAlarms(alarmStore.get().list.filter((x) => x.id !== alarm.id)).catch(() => {}); onClose(); }}><Icon name="trash" size={17} /> {tr("Supprimer")}</button>}
      </div>
    </Sheet>
  );
}
