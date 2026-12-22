import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import type { MediaItem } from '@umh/types';
import { Renderer, castCancelled, type RendererDevice } from '../plugins';
import { getSources } from '../direct/engine';
import type { DirectSource } from '../direct/vault';
import { CHROMECAST, bringBack, castAvailable, castControl, castStore, castToKodi, discoverRenderers, groupStore, groupVolume, initCast, joinCast, leaveCast, moveCast, stopCast, type CastDevice } from '../lib/cast';
import { privateReady, privateStore, setPrivateDelay, startPrivate, stopPrivate } from '../lib/privateAudio';
import { sendToTv } from '../lib/tvRemote';
import { fmtClock } from '../lib/format';
import { navigate, routes } from '../lib/router';
import { createStore, useSettings, useStore } from '../lib/store';
import { isKids } from '../lib/profiles';
import { Icon } from './icons';
import { Img } from './Img';
import { Sheet, SheetItem } from './Sheet';
import { toast } from './toast';
import { tr } from '../i18n';

export interface CastRequest {
  item?: MediaItem | null;
  /** Position actuelle, pour « Lire sur la TV » */
  position?: number;
  /** Envoie vers l'appareil choisi */
  pick: (d: CastDevice) => Promise<void>;
  /** Avant tout envoi hors de l'app (Kodi, TV) : quitter le lecteur, par exemple */
  leave?: () => void;
  /** Kodi et l'app de la TV savent lire un titre, pas une page de BD ni une file */
  only?: 'devices';
  /** Ajout d'un appareil à la diffusion, ou passage de l'un à l'autre */
  mode?: 'join' | 'move';
  container?: HTMLElement | null;
}

const request = createStore<CastRequest | null>('', null, false);
/** Télécommande dépliée */
const panel = createStore<boolean>('', false, false);

export const showCastPicker = (r: CastRequest): void => request.set(r);
export const showCastPanel = (): void => panel.set(true);
export const canCastSomewhere = (): boolean => castAvailable();

/** Appareils déjà trouvés : montrés tout de suite pendant que la recherche recommence */
let lastFound: RendererDevice[] = [];

function Picker({ req }: { req: CastRequest }) {
  const [found, setFound] = useState<RendererDevice[]>(lastFound);
  const [searching, setSearching] = useState(true);
  const [kodis, setKodis] = useState<DirectSource[]>([]);
  const [round, setRound] = useState(0);
  const tv = useSettings().tvAddress;
  const cur = useStore(castStore, (s) => s.device);
  const group = useStore(groupStore);
  useEffect(() => {
    let alive = true;
    setSearching(true);
    discoverRenderers()
      .then((d) => {
        lastFound = d;
        if (alive) setFound(d);
      })
      .catch(() => {})
      .finally(() => alive && setSearching(false));
    return () => {
      alive = false;
    };
  }, [round]);
  useEffect(() => {
    if (req.only !== 'devices') getSources().then((s) => setKodis(s.filter((x) => x.type === 'kodi' && x.enabled))).catch(() => {});
  }, [req]);
  const close = () => request.set(null);
  const run = (f: () => Promise<void>) => () => {
    close();
    void f().catch((e: Error) => {
      if (!castCancelled(e)) toast(e.message, 'err', undefined, 7000);
    });
  };
  const device = (d: CastDevice) => run(() => req.pick(d));
  const it = req.item;
  const video = !!it && !['track', 'book', 'podcast', 'station', 'comic', 'game'].includes(it.type) && !it.extra?.podcast;
  return (
    <Sheet over container={req.container} onClose={close} label={tr("Lire sur…")}>
      <div className="sheet-title cast-head">
        {req.mode === 'join' ? tr("Jouer aussi sur…") : tr("Lire sur un autre appareil")}
        {searching ? <div className="spinner sm" /> : <button className="icon-btn" onClick={() => setRound((n) => n + 1)} aria-label={tr("Chercher à nouveau")}><Icon name="refresh" size={19} /></button>}
      </div>
      {cur && !req.mode && <SheetItem icon={<Icon name="x" />} danger label={tr("Arrêter la diffusion sur {0}", [cur.name])} onClick={run(stopCast)} />}
      {Capacitor.isPluginAvailable('Cast') && req.mode !== 'join' && !(req.mode === 'move' && cur?.kind === 'chromecast') && <SheetItem icon={<Icon name="cast" />} label="Chromecast" right="Google Cast" onClick={device(CHROMECAST)} />}
      {found.filter((d) => !req.mode || (d.id !== cur?.id && !(req.mode === 'join' && group.some((g) => g.device.id === d.id)))).map((d) => (
        <SheetItem key={d.id} icon={<Icon name={d.kind === 'fcast' ? 'cast' : 'tv'} />} label={d.name} right={d.kind === 'dlna' ? 'DLNA' : 'FCast'} onClick={device(d)} />
      ))}
      {it && req.only !== 'devices' && kodis.map((k) => (
        <SheetItem
          key={k.id}
          icon={<Icon name="tv" />}
          label={k.name}
          right="Kodi"
          onClick={run(async () => {
            req.leave?.();
            await castToKodi(it, k.id);
            toast(tr("Lecture lancée sur {0}", [k.name]), 'ok', { label: tr("Télécommande"), run: () => navigate(routes.remote(k.id)) });
          })}
        />
      ))}
      {it && video && tv && req.only !== 'devices' && (
        <SheetItem
          icon={<Icon name="tv" />}
          label={tr("Ma TV")}
          right="Media Hub"
          onClick={run(async () => {
            await sendToTv(it, req.position);
            req.leave?.();
            toast(tr("Envoyé à la TV"), 'ok');
          })}
        />
      )}
      {Capacitor.isPluginAvailable('Renderer') && !isKids && !req.mode && <SheetItem icon={<Icon name="phone" />} label={tr("Recopier l'écran du téléphone")} right="Miracast · Smart View" onClick={run(() => Renderer.mirror())} />}
      <p className="muted cast-note">
        {req.mode === 'join' && `${tr("Le son peut être légèrement décalé d'un appareil à l'autre.")} `}{searching ? tr("Recherche des télés et enceintes du Wi-Fi…") : found.length ? tr("L'appareil doit être allumé et sur le même Wi-Fi que le téléphone.") : tr("Aucune télé ni enceinte DLNA trouvée. Vérifie qu'elle est allumée et sur le même Wi-Fi que le téléphone.")}
      </p>
    </Sheet>
  );
}

function Panel() {
  const c = useStore(castStore);
  const group = useStore(groupStore);
  const priv = useStore(privateStore);
  const [drag, setDrag] = useState<number | null>(null);
  const [vol, setVol] = useState<number | null>(null);
  const close = () => panel.set(false);
  const go = (a: Parameters<typeof castControl>[0], v?: number) => void castControl(a, v).catch((e: Error) => toast(e.message, 'err'));
  if (!c.device) return null;
  const at = drag ?? c.position;
  const pct = c.duration ? Math.min(100, (at / c.duration) * 100) : 0;
  const seekable = !c.live && !c.photo && c.duration > 0;
  const v = vol ?? c.volume;
  return (
    <Sheet onClose={close} label={tr("Diffusion en cours")}>
      <div className="cast-panel">
        <Img src={c.image} className="art" fallback={<div className="art ph"><Icon name="cast" size={42} /></div>} />
        <div className="t">{c.title || c.device.name}</div>
        {c.subtitle && <div className="s">{c.subtitle}</div>}
        <div className="d"><Icon name="cast" size={15} /> {c.state === 'buffering' ? tr("Chargement sur {0}…", [c.device.name]) : c.device.name}{c.live ? ` · ${tr("En direct")}` : ''}</div>
        {seekable && (
          <div className="seekline">
            <input
              type="range"
              className="np-range"
              min={0}
              max={Math.round(c.duration)}
              value={Math.round(at)}
              style={{ ['--pct' as string]: `${pct}%` }}
              onChange={(e) => setDrag(+e.target.value)}
              onPointerUp={() => {
                if (drag !== null) go('seek', drag);
                setDrag(null);
              }}
              onKeyUp={() => {
                if (drag !== null) go('seek', drag);
                setDrag(null);
              }}
              aria-label={tr("Position")}
            />
            <div className="times"><span>{fmtClock(at)}</span><span>-{fmtClock(Math.max(0, c.duration - at))}</span></div>
          </div>
        )}
        {!c.photo && (
          <div className="keys">
            {c.queue > 1 && <button className="icon-btn" onClick={() => go('prev')} aria-label={tr("Précédent")}><Icon name="skip-back" size={26} /></button>}
            {seekable && <button className="icon-btn" onClick={() => go('seek', Math.max(0, c.position - 10))} aria-label={tr("Reculer de {0} s", [10])}><Icon name="replay" size={26} /></button>}
            <button className="icon-btn big" onClick={() => go(c.state === 'paused' ? 'play' : 'pause')} aria-label={c.state === 'paused' ? tr("Lecture") : tr("Pause")}>
              {c.state === 'buffering' ? <div className="spinner sm" /> : <Icon name={c.state === 'paused' ? 'play' : 'pause'} size={32} />}
            </button>
            {seekable && <button className="icon-btn" onClick={() => go('seek', Math.min(c.duration - 1, c.position + 30))} aria-label={tr("Avancer de {0} s", [30])}><Icon name="forward" size={26} /></button>}
            {c.queue > 1 && <button className="icon-btn" onClick={() => go('next')} aria-label={tr("Suivant")}><Icon name="skip-fwd" size={26} /></button>}
          </div>
        )}
        {v !== undefined && !c.photo && !priv.on && (
          <div className="vol">
            <Icon name="volume" size={20} />
            <input
              type="range"
              className="np-range"
              min={0}
              max={100}
              value={Math.round(v * 100)}
              style={{ ['--pct' as string]: `${v * 100}%` }}
              onChange={(e) => setVol(+e.target.value / 100)}
              onPointerUp={() => {
                if (vol !== null) go('volume', vol);
                setVol(null);
              }}
              onKeyUp={() => {
                if (vol !== null) go('volume', vol);
                setVol(null);
              }}
              aria-label={tr("Volume")}
            />
          </div>
        )}
        {privateReady(c.item, c.live, c.photo) && (
          <div className={`cast-private ${priv.on ? 'on' : ''}`}>
            <button className="btn btn-soft btn-sm" disabled={priv.busy} onClick={() => void (priv.on ? stopPrivate() : startPrivate()).catch((e: Error) => toast(e.message, 'err'))}>
              {priv.busy ? <div className="spinner sm" /> : <Icon name={priv.on ? 'x' : 'headphones'} size={17} />} {priv.on ? tr("Remettre le son sur la télé") : tr("Écouter sur le téléphone")}
            </button>
            {priv.on && (
              <>
                {priv.langs.length > 1 && (
                  <div className="chip-row">
                    {priv.langs.map((l) => <button key={l.code} className={`chip ${l.code === priv.lang ? 'active' : ''}`} onClick={() => void startPrivate(l.code).catch((e: Error) => toast(e.message, 'err'))}>{l.label}</button>)}
                  </div>
                )}
                <div className="row">
                  <button className="icon-btn" onClick={() => setPrivateDelay(priv.delay - 50)} aria-label={tr("Son plus tard")}><Icon name="minus" size={18} /></button>
                  <span>{tr("Décalage du son : {0} ms", [priv.delay > 0 ? `+${priv.delay}` : priv.delay])}</span>
                  <button className="icon-btn" onClick={() => setPrivateDelay(priv.delay + 50)} aria-label={tr("Son plus tôt")}><Icon name="plus" size={18} /></button>
                </div>
                <p className="muted">{tr("Le calage prend quelques secondes. Si les lèvres et la voix ne vont pas ensemble, ajuste le décalage : il est retenu pour cette télé.")}</p>
              </>
            )}
          </div>
        )}
        {group.map((g) => (
          <div key={g.device.id} className="cast-also">
            <Icon name="tv" size={18} />
            <b>{g.device.name}</b>
            {g.state === 'joining' ? <div className="spinner sm" /> : g.volume !== undefined && <input type="range" className="np-range" min={0} max={100} value={Math.round(g.volume * 100)} style={{ ['--pct' as string]: `${g.volume * 100}%` }} onChange={(e) => groupVolume(g.device.id, +e.target.value / 100)} aria-label={tr("Volume de {0}", [g.device.name])} />}
            <button className="icon-btn" onClick={() => leaveCast(g.device.id)} aria-label={tr("Arrêter la diffusion sur {0}", [g.device.name])}><Icon name="x" size={18} /></button>
          </div>
        ))}
        {c.item && !c.photo && (
          <div className="cast-moves">
            <button className="btn btn-soft btn-sm" onClick={() => { close(); void bringBack().catch((e: Error) => toast(e.message, 'err')); }}><Icon name="phone" size={17} /> {tr("Continuer ici")}</button>
            <button className="btn btn-soft btn-sm" onClick={() => showCastPicker({ item: c.item, only: 'devices', mode: 'move', pick: moveCast })}><Icon name="cast" size={17} /> {tr("Changer d'appareil")}</button>
            {Capacitor.isPluginAvailable('Renderer') && <button className="btn btn-soft btn-sm" onClick={() => showCastPicker({ item: c.item, only: 'devices', mode: 'join', pick: joinCast })}><Icon name="plus" size={17} /> {tr("Ajouter un appareil")}</button>}
          </div>
        )}
        <button className="btn btn-soft" onClick={() => { close(); void stopCast(); }}><Icon name="x" size={18} /> {tr("Arrêter la diffusion")}</button>
      </div>
    </Sheet>
  );
}

/** Barre « en cours sur la télé », sélecteur d'appareil et télécommande */
export function CastHost({ hidden }: { hidden: boolean }) {
  const req = useStore(request);
  const open = useStore(panel);
  const device = useStore(castStore, (s) => s.device);
  const title = useStore(castStore, (s) => s.title);
  const image = useStore(castStore, (s) => s.image);
  const state = useStore(castStore, (s) => s.state);
  const pct = useStore(castStore, (s) => (s.duration && !s.live ? Math.round((s.position / s.duration) * 200) / 2 : 0));
  const photo = useStore(castStore, (s) => s.photo);
  useEffect(() => initCast(), []);
  const bar = !!device && !hidden;
  useEffect(() => {
    document.documentElement.style.setProperty('--cast-h', bar ? '72px' : '0px');
    if (!device) panel.set(false);
  }, [bar, device]);
  return (
    <>
      {bar && (
        <div className="mini castbar" role="region" aria-label={tr("Diffusion en cours")}>
          <button style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1, minWidth: 0 }} onClick={() => panel.set(true)}>
            <Img src={image} fallback={<div className="ph"><Icon name="cast" size={20} /></div>} />
            <div className="b">
              <div className="t">{title || device.name}</div>
              <div className="s"><Icon name="cast" size={12} /> {state === 'buffering' ? tr("Chargement sur {0}…", [device.name]) : device.name}</div>
            </div>
          </button>
          {!photo && (
            <button className="icon-btn" onClick={() => void castControl(state === 'paused' ? 'play' : 'pause').catch((e: Error) => toast(e.message, 'err'))} aria-label={state === 'paused' ? tr("Lecture") : tr("Pause")}>
              {state === 'buffering' ? <div className="spinner sm" /> : <Icon name={state === 'paused' ? 'play' : 'pause'} size={24} />}
            </button>
          )}
          <button className="icon-btn" onClick={() => void stopCast()} aria-label={tr("Arrêter la diffusion")}><Icon name="x" size={22} /></button>
          {pct > 0 && <div className="prog"><div style={{ width: `${pct}%` }} /></div>}
        </div>
      )}
      {open && device && !hidden && <Panel />}
      {req && <Picker req={req} />}
    </>
  );
}
