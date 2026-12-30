import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Alarm, Downloads, NativePlayer, type Abilities } from '../plugins';
import { formatBytes } from '../direct/util';
import { playbackCaps } from '../direct/caps';
import { settingsStore } from '../lib/store';
import { recorderReady } from '../lib/recorder';
import { Icon } from './icons';
import { locale, tr } from '../i18n';

const size = (h: number) => (h >= 4320 ? '8K' : h >= 2160 ? '4K' : h ? `${h}p` : '');

/** Une note courte dans l'enceinte gauche (-1), droite (1) ou les deux (0) */
async function beep(ctx: AudioContext, pan: number): Promise<void> {
  await ctx.resume();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const side = ctx.createStereoPanner();
  side.pan.value = pan;
  osc.frequency.value = pan < 0 ? 440 : pan > 0 ? 660 : 550;
  const t = ctx.currentTime;
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(0.35, t + 0.04);
  gain.gain.setValueAtTime(0.35, t + 0.6);
  gain.gain.linearRampToValueAtTime(0, t + 0.75);
  osc.connect(gain).connect(side).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + 0.8);
  await new Promise((r) => setTimeout(r, 900));
}

type Note = 'ok' | 'denied' | 'sent' | 'failed';

/** Image, son, notifications, enregistrement : ce qui marche sur cet appareil */
export function DeviceTests({ onLines }: { onLines: (l: string[]) => void }) {
  const [can, setCan] = useState<Abilities | null>(null);
  const [side, setSide] = useState<number | null>(null);
  const [heard, setHeard] = useState<boolean | null>(null);
  const [asked, setAsked] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  const [exact, setExact] = useState<boolean | null>(null);
  const [free, setFree] = useState<number | null>(null);
  const audio = useRef<AudioContext | null>(null);
  const phone = Capacitor.isNativePlatform();
  useEffect(() => {
    if (phone && Capacitor.isPluginAvailable('NativePlayer')) NativePlayer.abilities().then((a) => a?.video && setCan(a)).catch(() => {});
    if (phone && Capacitor.isPluginAvailable('Alarm')) Alarm.state().then((a) => setExact(a.exact)).catch(() => {});
    if (phone && Capacitor.isPluginAvailable('Downloads')) Downloads.space({ volume: settingsStore.get().downloadVolume }).then((s) => setFree(s.free)).catch(() => {});
    if (phone && Capacitor.isPluginAvailable('LocalNotifications')) LocalNotifications.checkPermissions().then((p) => setNote(p.display === 'granted' ? 'ok' : p.display === 'denied' ? 'denied' : null)).catch(() => {});
    return () => void audio.current?.close().catch(() => {});
  }, [phone]);

  const web = playbackCaps();
  const video = can?.video.map((v) => ({ name: v.name, text: v.height ? `${size(v.height)}${v.hard ? '' : ` · ${tr("sans la puce vidéo")}`}` : tr("Non"), ok: v.height > 0 && v.hard }))
    ?? web.videoCodecs.map((name) => ({ name: name.toUpperCase(), text: tr("Oui"), ok: true }));
  const hdr = can?.hdr.join(', ');
  const sound = can?.sound.join(', ');

  const report = JSON.stringify([
    ...video.map((v) => `${v.name} : ${v.text}`),
    ...(can ? [`Écran : ${size(can.screen)} · ${can.rates.join('/')} Hz · HDR : ${hdr || 'non'}`, `Sorties : ${sound || 'stéréo / PCM'} · ${can.channels} canaux`] : []),
    `Son entendu : ${heard === null ? 'pas essayé' : heard ? 'oui' : 'NON'}`,
    `Notifications : ${note ?? 'pas essayé'}`,
    ...(exact === null ? [] : [`Alarmes exactes : ${exact ? 'oui' : 'NON'}`]),
  ]);
  useEffect(() => onLines(JSON.parse(report) as string[]), [report, onLines]);

  const listen = async () => {
    setHeard(null);
    setAsked(false);
    const ctx = (audio.current ??= new AudioContext());
    for (const s of [-1, 1, 0]) {
      setSide(s);
      await beep(ctx, s).catch(() => {});
    }
    setSide(null);
    setAsked(true);
  };
  const notify = async () => {
    try {
      const p = await LocalNotifications.requestPermissions();
      if (p.display !== 'granted') return setNote('denied');
      await LocalNotifications.schedule({ notifications: [{ id: 26_000, title: 'Media Hub', body: tr("Les notifications marchent."), schedule: { at: new Date(Date.now() + 1500) } }] });
      setNote('sent');
    } catch {
      setNote('failed');
    }
  };
  const mark = (ok: boolean, text: string) => <span className={`status ${ok ? 'ok' : 'err'}`}>{text}</span>;
  return (
    <>
      <div className="settings-group">
        <h3>{tr("Image")}</h3>
        <div className="settings-card">
          {video.map((v) => <div key={v.name} className="setting"><div className="b"><div className="t">{v.name}</div></div><div className="v">{v.ok ? <span className="status ok">{v.text}</span> : v.text}</div></div>)}
          {can && <div className="setting"><div className="b"><div className="t">HDR</div></div><div className="v">{hdr || tr("Non")}</div></div>}
          {can && <div className="setting"><div className="b"><div className="t">{tr("Écran")}</div></div><div className="v">{size(can.screen)} · {can.rates.join(' / ')} Hz</div></div>}
        </div>
        <p className="page-sub" style={{ padding: 0, marginTop: 8 }}>{tr("Un format absent n'empêche pas la lecture : le serveur le convertit, ou l'appareil s'en charge sans sa puce vidéo.")}</p>
      </div>
      <div className="settings-group">
        <h3>{tr("Son")}</h3>
        <div className="settings-card">
          <div className="setting" style={{ flexWrap: 'wrap' }}>
            <div className="b">
              <div className="t">{tr("Enceintes")}</div>
              <div className="s">{side !== null ? (side < 0 ? tr("Gauche…") : side > 0 ? tr("Droite…") : tr("Les deux…")) : heard === false ? tr("Vérifie le volume et la sortie choisie (casque, Bluetooth, télé)") : asked && heard === null ? tr("Tu as entendu gauche, droite, puis les deux ?") : tr("Trois notes : gauche, droite, puis les deux")}</div>
            </div>
            {asked && heard === null ? (
              <>
                <button className="btn btn-accent btn-sm" onClick={() => setHeard(true)}>{tr("Oui")}</button>
                <button className="btn btn-soft btn-sm" onClick={() => setHeard(false)}>{tr("Non")}</button>
              </>
            ) : (
              <>
                {heard !== null && <div className="v">{mark(heard, heard ? tr("Oui") : tr("Non"))}</div>}
                <button className="btn btn-soft btn-sm" disabled={side !== null} onClick={() => void listen()}><Icon name="volume" size={16} /> {tr("Écouter")}</button>
              </>
            )}
          </div>
          {can && <div className="setting"><div className="b"><div className="t">{tr("Envoyé tel quel à l'ampli")}</div></div><div className="v">{sound || tr("Rien : converti en stéréo ou PCM")}</div></div>}
        </div>
      </div>
      {phone && (
        <div className="settings-group">
          <h3>{tr("Notifications et enregistrement")}</h3>
          <div className="settings-card">
            <div className="setting">
              <div className="b">
                <div className="t">{tr("Notifications")}</div>
                <div className="s">{note === 'denied' ? tr("Refusées : à autoriser dans les réglages Android de l'app") : note === 'sent' ? tr("Envoyée : elle doit apparaître en haut de l'écran") : note === 'failed' ? tr("Cet appareil n'en affiche pas") : tr("Envoie une notification d'essai")}</div>
              </div>
              <button className="btn btn-soft btn-sm" onClick={() => void notify()}><Icon name="bell" size={16} /> {tr("Essayer")}</button>
            </div>
            {recorderReady() && exact !== null && (
              <div className="setting">
                <div className="b"><div className="t">{tr("Enregistrer à l'heure dite")}</div><div className="s">{exact ? tr("Android réveille l'app au bon moment") : tr("Android peut décaler le début de plusieurs minutes")}</div></div>
                {exact ? <div className="v">{mark(true, tr("Oui"))}</div> : <button className="btn btn-accent btn-sm" onClick={() => void Alarm.allow().catch(() => {})}>{tr("Autoriser")}</button>}
              </div>
            )}
            {free !== null && <div className="setting"><div className="b"><div className="t">{tr("Place libre")}</div><div className="s">{tr("Environ {0} h de chaîne HD", [Math.floor(free / 3e9).toLocaleString(locale)])}</div></div><div className="v">{mark(free > 3e9, formatBytes(free))}</div></div>}
          </div>
        </div>
      )}
    </>
  );
}
