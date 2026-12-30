import { useEffect, useRef, useState } from 'react';
import { getGame, getItem } from '../direct/engine';
import type { GameInfo } from '../direct/types';
import { useBackClose, whenSettled } from '../lib/backClose';
import { CORES, NEEDS_BIOS, consoleFor } from '../lib/consoles';
import { addSlot, biosOf, gamesStore, hashOf, install, keep, keepFiles, kept, noteGame, offlineGame, pickSave, romOf, savedFiles, slotState, startGame, type Running } from '../lib/emulator';
import { openPads, padAvailable } from '../lib/padServer';
import { CheatsSheet, PadSheet, SlotsSheet, type OpenPads } from '../ui/GameSheets';
import { relDate } from '../lib/format';
import { useImageSrc } from '../lib/nativeImage';
import { back } from '../lib/router';
import { setVideoPlaying } from '../lib/screenTime';
import { audioStore } from '../player/audioStore';
import { httpBlob } from '../direct/http';
import { NativePlayer } from '../plugins';
import { Capacitor } from '@capacitor/core';
import { tr } from '../i18n';
import { Icon } from '../ui/icons';
import { Sheet, SheetItem } from '../ui/Sheet';
import { toast } from '../ui/toast';

type Info = Omit<GameInfo, 'item'>;
type Phase = 'load' | 'ask' | 'play' | 'leave' | 'error';
const TV = () => document.documentElement.classList.contains('tv');
const mb = (n: number) => (n / 1e6).toFixed(n < 1e7 ? 1 : 0);

/** Partie d'un jeu rétro : préparation, jeu plein écran, menu de pause, sauvegardes rangées sur le serveur */
export default function GamePage({ refId }: { refId: string }) {
  const [title, setTitle] = useState('');
  const [poster, setPoster] = useState<string>();
  const [phase, setPhase] = useState<Phase>('load');
  const [step, setStep] = useState(tr("Préparation…"));
  const [pct, setPct] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [menu, setMenu] = useState(false);
  const [fast, setFast] = useState(false);
  const [sheet, setSheet] = useState<'slots' | 'cheats' | 'pads' | null>(null);
  const [canRewind, setCanRewind] = useState(false);
  const pads = useRef<OpenPads | null>(null);
  const [frozenAt, setFrozenAt] = useState<number>();
  /** Une sauvegarde faite ailleurs est plus récente que la partie figée */
  const [newer, setNewer] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const run = useRef<Running | null>(null);
  const info = useRef<Info | null>(null);
  const frozen = useRef<(() => Promise<Uint8Array | null>) | null>(null);
  const answer = useRef<((resume: boolean) => void) | null>(null);
  const gone = useRef(false);
  const since = useRef(0);
  const art = useImageSrc(poster);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  const openMenu = () => {
    if (phaseRef.current !== 'play') return;
    run.current?.pause();
    setMenu(true);
  };
  const openRef = useRef(openMenu);
  openRef.current = openMenu;
  const closeMenu = () => {
    setMenu(false);
    setSheet(null);
    if (phaseRef.current !== 'play') return;
    run.current?.resume();
    frame.current?.contentWindow?.focus();
  };
  // Retour : ouvre le menu de pause au lieu de quitter la partie par accident
  useBackClose(phase === 'play' && !menu, openMenu);

  /** Sauvegarde du jeu : gardée ici tout de suite, puis envoyée si elle a changé */
  const busy = useRef<Promise<void>>(Promise.resolve());
  const store = (freeze: boolean, send = true): Promise<void> => {
    const r = run.current;
    const g = info.current;
    if (!r || !g) return Promise.resolve();
    // Demandés tout de suite, dans l'ordre : la page du jeu répond même si l'app passe en arrière-plan
    const asked = Promise.all([r.save(), freeze ? r.state() : null, r.files()]);
    const secs = since.current ? (Date.now() - since.current) / 1000 : 0;
    since.current = Date.now();
    const old = gamesStore.get()[refId];
    noteGame(refId, { at: Date.now(), secs: (old?.secs ?? 0) + secs });
    const core = consoleFor(g.slug)!.core;
    return (busy.current = busy.current.catch(() => {}).then(async () => {
      const [save, st, files] = await asked;
      await keepFiles(refId, files);
      if (st) {
        await keep(`state/${refId}`, st);
        noteGame(refId, { state: Date.now() });
      }
      if (save && send) {
        const hash = await hashOf(save);
        if (hash !== gamesStore.get()[refId]?.save?.hash) {
          const at = await g.putSave(save, core, `${g.saveName} [MediaHub].srm`);
          noteGame(refId, { save: { hash, at: at ?? '' } });
        }
      }
      if (st && send && st.length < 16e6) await g.putState(st, core, `${g.saveName} [MediaHub].state`);
    }));
  };
  const storeRef = useRef(store);
  storeRef.current = store;

  useEffect(() => {
    gone.current = false;
    audioStore.set((s) => (s.playing ? { ...s, playing: false } : s));
    const cancelled = () => gone.current;
    const native = Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('NativePlayer');
    if (native) void NativePlayer.setFullscreen({ on: true }).catch(() => {});
    void (async () => {
      let g: Info;
      try {
        const full = await getGame(refId);
        g = full;
        setTitle(full.item.title);
        setPoster(full.item.poster);
      } catch (e) {
        const off = await offlineGame(refId).catch(() => null);
        if (!off) throw e;
        g = off;
        void getItem(refId).then((i) => i && setTitle(i.title)).catch(() => {});
      }
      const con = consoleFor(g.slug);
      if (!con) throw new Error(tr("Cette console n'est pas prise en charge"));
      info.current = g;
      if (cancelled()) return;
      if (NEEDS_BIOS.has(con.system) && !g.bios.length) toast(refId.startsWith('device:') ? tr("Cette console demande son BIOS : ajoute-le dans « Mes jeux » si le jeu ne démarre pas") : tr("Cette console demande son BIOS : ajoute-le dans RomM si le jeu ne démarre pas"), 'info', undefined, 6000);
      setStep(tr("Installation de la console ({0} Mo, une seule fois)…", [mb(CORES[con.core].size)]));
      await install(con.core, (n, all) => setPct(n / all));
      if (cancelled()) return;
      setPct(null);
      setStep(tr("Chargement du jeu…"));
      const [files, rom, bios] = await Promise.all([savedFiles(refId), romOf(refId, g.rom, (n, all) => all && setPct(Math.min(1, n / all))), biosOf(refId.split(':')[0], g.bios)]);
      if (cancelled()) return;
      const before = gamesStore.get()[refId];
      noteGame(refId, { core: con.core, slug: g.slug, rom: { name: g.rom.name, size: g.rom.size }, bios: g.bios.map(({ name, size }) => ({ name, size })), saveName: g.saveName });

      // Partie figée la dernière fois, ici ou sur un autre appareil : la plus récente
      const here = before?.core === con.core ? before.state : undefined;
      const there = g.states.find((s) => s.emulator === con.core);
      const thereAt = there ? +new Date(there.at) : 0;
      let resume = false;
      if (here || thereAt) {
        // Le serveur date l'envoi quelques instants après l'appareil : ce n'est pas une autre partie
        const remote = there && thereAt > (here ?? 0) + 120_000;
        frozen.current = async () => {
          const b = remote ? await httpBlob(there.url, { headers: there.headers }) : await kept(`state/${refId}`);
          return b ? new Uint8Array(await b.arrayBuffer()) : null;
        };
        setFrozenAt(remote ? thereAt : here);
        const last = g.saves[0];
        setNewer(!!last && last.at !== before?.save?.at && +new Date(last.at) > (remote ? thereAt : here ?? 0) + 120_000);
        setPhase('ask');
        resume = await new Promise<boolean>((ok) => (answer.current = ok));
        if (cancelled()) return;
        setPhase('load');
      }
      setPct(null);
      setStep(tr("Démarrage…"));
      const touch = !TV() && navigator.maxTouchPoints > 0;
      const [r, st] = await Promise.all([startGame(frame.current!, { con, rom, name: g.rom.name, bios, files, touch, cancelled, onMenu: () => openRef.current() }), resume ? frozen.current!().catch(() => null) : null]);
      if (cancelled()) return r.close();
      run.current = r;
      setCanRewind(r.canRewind);

      // Sauvegarde du jeu (pile de la cartouche, carte mémoire)
      const local = await r.save();
      const remote = g.saves[0];
      const plan = pickSave({ local: local ? await hashOf(local) : undefined, synced: before?.save, remote: remote?.at, playedAt: before?.at ?? 0 });
      if (plan.use === 'remote') {
        try {
          const b = new Uint8Array(await (await httpBlob(remote.url, { headers: remote.headers })).arrayBuffer());
          if (plan.shelter && local) await g.putSave(local, con.core, `${g.saveName} [MediaHub].srm`);
          if (cancelled()) return;
          const hash = await hashOf(b);
          await r.putSave(b);
          noteGame(refId, { save: { hash, at: remote.at } });
        } catch {
          toast(tr("La sauvegarde de RomM n'a pas pu être récupérée : la partie démarre avec celle de cet appareil"), 'err');
        }
      }
      if (st) await r.putState(st).catch(() => {});
      if (cancelled()) return;
      const cheats = gamesStore.get()[refId]?.cheats?.filter((c) => c.on).map((c) => c.code);
      if (cheats?.length) r.cheats(cheats);
      since.current = Date.now();
      noteGame(refId, { at: Date.now() });
      setPhase('play');
      frame.current?.contentWindow?.focus();
      void g.played().catch(() => {});
    })().catch((e: Error) => {
      if (cancelled()) return;
      setError(e.message);
      setPhase('error');
    });

    const hidden = () => {
      if (!document.hidden || phaseRef.current !== 'play') return;
      void storeRef.current(true).catch(() => {});
      openRef.current();
    };
    const lock = () => openRef.current();
    let n = 0;
    // Sur l'appareil toutes les 30 secondes, vers le serveur toutes les 2 minutes
    const every = window.setInterval(() => phaseRef.current === 'play' && !document.hidden && void storeRef.current(false, ++n % 4 === 0).catch(() => {}), 30_000);
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('umh-screen-lock', lock);
    return () => {
      gone.current = true;
      answer.current?.(false);
      window.clearInterval(every);
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('umh-screen-lock', lock);
      if (native) void NativePlayer.setFullscreen({ on: false }).catch(() => {});
      run.current?.close();
      run.current = null;
      pads.current?.close();
      pads.current = null;
    };
  }, [refId]);

  // Écran allumé, et temps d'écran compté, pendant la partie
  const playing = phase === 'play' && !menu;
  useEffect(() => {
    if (!playing) return;
    setVideoPlaying(true);
    let lock: { release(): Promise<void> } | null = null;
    let off = false;
    const nav = navigator as unknown as { wakeLock?: { request(t: string): Promise<{ release(): Promise<void> }> } };
    void nav.wakeLock?.request('screen').then((l) => (off ? void l.release() : (lock = l))).catch(() => {});
    return () => {
      off = true;
      setVideoPlaying(false);
      void lock?.release().catch(() => {});
    };
  }, [playing]);

  // Manette : Select + Start ouvre le menu ; dedans, la croix et A / B suffisent
  const menuRef = useRef(menu);
  menuRef.current = menu;
  const sheetRef = useRef(sheet);
  sheetRef.current = sheet;
  const closeRef = useRef(closeMenu);
  closeRef.current = closeMenu;
  useEffect(() => {
    if (phase !== 'play') return;
    let held = 0;
    let was = new Set<string>();
    let pad = false;
    const t = window.setInterval(() => {
      const r = run.current;
      const pads = r?.pads();
      if (!!pads?.count !== pad) {
        pad = !!pads?.count;
        r?.touchPad(!pad && !TV() && navigator.maxTouchPoints > 0);
      }
      const now = new Set(pads?.on);
      const hit = (k: string) => now.has(k) && !was.has(k);
      if (!menuRef.current) {
        held = now.has('b8') && now.has('b9') ? held + 1 : 0;
        if (held === 8) openRef.current();
      } else {
        const all = [...document.querySelectorAll<HTMLElement>('.sheet button:not([disabled])')];
        const i = all.indexOf(document.activeElement as HTMLElement);
        const go = hit('b13') ? 1 : hit('b12') ? -1 : 0;
        if (go && all.length) {
          document.body.classList.add('tv-nav');
          all[(i + go + all.length) % all.length].focus();
        }
        if (hit('b0')) all[i]?.click();
        if (hit('b1')) (sheetRef.current ? setSheet(null) : closeRef.current());
      }
      was = now;
    }, 60);
    return () => window.clearInterval(t);
  }, [phase]);

  const leave = async () => {
    setMenu(false);
    setPhase('leave');
    const sent = await Promise.race([store(true).then(() => 'ok', () => 'ko'), new Promise<string>((ok) => window.setTimeout(() => ok('ko'), 20_000))]);
    if (sent === 'ko') toast(tr("Partie gardée sur cet appareil. Elle sera envoyée à RomM la prochaine fois."), 'info');
    whenSettled(() => back('/libraries'));
  };
  const act = (f: () => void) => () => {
    closeMenu();
    f();
  };
  /** Le jeu tourne à nouveau : son image et son état sont ceux du même instant, à un souffle près */
  const keepMoment = async () => {
    const r = run.current;
    if (!r) return;
    const [st, shot] = await Promise.all([r.state(), r.shot()]);
    if (!st) return toast(tr("Cette console ne permet pas de garder un moment"), 'info');
    await addSlot(refId, st, shot);
    await store(true).then(() => toast(tr("Moment gardé"), 'ok'), () => toast(tr("Moment gardé sur cet appareil"), 'info'));
  };
  const goTo = async (at: number | 'last') => {
    const b = at === 'last' ? await kept(`state/${refId}`).then(async (x) => x && new Uint8Array(await x.arrayBuffer())) : await slotState(refId, at);
    if (b) await run.current?.putState(b).catch(() => {});
    else toast(tr("Ce moment n'est plus sur l'appareil"), 'err');
  };
  /** Le programme remonte six images à la fois : dix secondes de jeu en moins de deux */
  const goBack = () => {
    run.current?.rewind(true);
    window.setTimeout(() => run.current?.rewind(false), 10_000 / 6);
  };
  const showPads = async () => {
    try {
      pads.current ??= await openPads(title || tr("Jeu"), (p, b, down) => run.current?.press(p, b, down));
      setSheet('pads');
    } catch (e) {
      toast((e as Error).message, 'err');
    }
  };
  const hold = (on: boolean) => () => run.current?.rewind(on);

  return (
    <div className="game">
      <iframe ref={frame} title={title || tr("Jeu")} className={phase === 'play' ? '' : 'off'} sandbox="allow-scripts allow-pointer-lock" allow="gamepad *; autoplay *; fullscreen *; screen-wake-lock *; focus-without-user-activation *" />
      {phase === 'play' && !menu && !TV() && canRewind && <button className="icon-btn glass game-rewind" onPointerDown={hold(true)} onPointerUp={hold(false)} onPointerCancel={hold(false)} onPointerLeave={hold(false)} onContextMenu={(e) => e.preventDefault()} aria-label={tr("Revenir en arrière (garder appuyé)")}><Icon name="rotate-ccw" size={18} /></button>}
      {phase === 'play' && !menu && !TV() && <button className="icon-btn glass game-menu" onClick={openMenu} aria-label={tr("Menu du jeu")}><Icon name="pause" size={18} /></button>}
      {phase !== 'play' && (
        <div className="game-wait">
          {art && <img className="game-art" src={art} alt="" />}
          {title && <h1>{title}</h1>}
          {phase === 'load' && (
            <>
              <p role="status">{step}</p>
              {pct !== null ? <div className="progress-line"><div style={{ width: `${Math.round(pct * 100)}%` }} /></div> : <div className="spinner" />}
              <button className="btn btn-soft" onClick={() => back('/libraries')}>{tr("Annuler")}</button>
            </>
          )}
          {phase === 'ask' && (
            <>
              <button className="btn btn-accent" autoFocus={!newer} onClick={() => answer.current?.(true)}><Icon name="play" size={20} />{tr("Reprendre la partie")}</button>
              {frozenAt && <p>{tr("Arrêtée {0}", [relDate(new Date(frozenAt).toISOString())])}</p>}
              {newer && <p role="note">{tr("Une sauvegarde plus récente, faite sur un autre appareil, sera chargée si tu démarres normalement.")}</p>}
              <button className="btn btn-soft" autoFocus={newer} onClick={() => answer.current?.(false)}>{tr("Démarrer le jeu normalement")}</button>
            </>
          )}
          {phase === 'leave' && <><p role="status">{tr("Enregistrement de la partie…")}</p><div className="spinner" /></>}
          {phase === 'error' && <><p role="alert">{error}</p><button className="btn btn-accent" autoFocus onClick={() => back('/libraries')}>{tr("Retour")}</button></>}
        </div>
      )}
      {menu && phase === 'play' && sheet === 'slots' && <SlotsSheet refId={refId} last={gamesStore.get()[refId]?.state} onPick={(at) => act(() => void goTo(at))()} onClose={() => setSheet(null)} />}
      {menu && phase === 'play' && sheet === 'cheats' && <CheatsSheet refId={refId} apply={(c) => run.current?.cheats(c)} onClose={() => setSheet(null)} />}
      {menu && phase === 'play' && sheet === 'pads' && pads.current && <PadSheet pads={pads.current} onClose={closeMenu} />}
      {menu && phase === 'play' && !sheet && (
        <Sheet over onClose={closeMenu} label={tr("Menu du jeu")}>
          <div className="sheet-title">{title || tr("Jeu")}</div>
          <SheetItem icon={<Icon name="play" />} label={tr("Reprendre")} onClick={closeMenu} />
          <SheetItem icon={<Icon name="download" />} label={tr("Garder ce moment")} onClick={act(() => void keepMoment().catch((e: Error) => toast(e.message, 'err')))} />
          <SheetItem icon={<Icon name="image" />} label={tr("Moments gardés")} right={<Icon name="chevron-right" size={18} />} onClick={() => setSheet('slots')} />
          {canRewind && <SheetItem icon={<Icon name="replay" />} label={tr("Revenir 10 secondes en arrière")} onClick={act(goBack)} />}
          <SheetItem icon={<Icon name="forward" />} active={fast} label={fast ? tr("Vitesse normale") : tr("Accélérer le jeu")} onClick={act(() => { run.current?.fast(!fast); setFast(!fast); })} />
          {padAvailable() && <SheetItem icon={<Icon name="phone" />} label={tr("Un téléphone comme manette")} onClick={() => void showPads()} />}
          <SheetItem icon={<Icon name="key" />} label={tr("Codes de triche")} right={<Icon name="chevron-right" size={18} />} onClick={() => setSheet('cheats')} />
          {!TV() && <SheetItem icon={<Icon name="gamepad" />} label={tr("Choisir les touches")} onClick={act(() => run.current?.controls())} />}
          <SheetItem icon={<Icon name="refresh" />} label={tr("Redémarrer la console")} onClick={act(() => run.current?.restart())} />
          <SheetItem icon={<Icon name="x" />} label={tr("Quitter le jeu")} onClick={() => void leave()} />
          <p className="muted" style={{ margin: "6px 20px 0", fontSize: ".85rem" }}>{tr("À la manette : Select + Start ouvre ce menu.")}</p>
        </Sheet>
      )}
    </div>
  );
}
