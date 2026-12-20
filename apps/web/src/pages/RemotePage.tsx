import { useCallback, useEffect, useRef, useState } from 'react';
import { getSources, remoteControl } from '../direct/engine';
import type { DirectSource } from '../direct/vault';
import { fmtClock } from '../lib/format';
import { back } from '../lib/router';
import { haptic } from '../lib/theme';
import { Icon } from '../ui/icons';
import { toast } from '../ui/toast';
import { useImageSrc } from '../lib/nativeImage';
import { tr } from '../i18n';

interface KState {
  active: boolean;
  playing?: boolean;
  percentage?: number;
  time?: number;
  total?: number;
  title?: string;
  art?: string;
  volume?: number;
  muted?: boolean;
}

export default function RemotePage({ sourceId, refId }: { sourceId: string; refId?: string }) {
  const [src, setSrc] = useState<DirectSource | null>(null);
  const [st, setSt] = useState<KState>({ active: false });
  const art = useImageSrc(st.art);
  const [err, setErr] = useState<string | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const opened = useRef(false);
  const base = `${sourceId}:`;

  const cmd = useCallback(
    async (action: string, value?: number | string) => {
      haptic(12);
      try {
        await remoteControl(base, action, value);
        window.setTimeout(() => void poll(), 350);
      } catch (e) {
        toast((e as Error).message, 'err');
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [base],
  );

  const poll = useCallback(async () => {
    try {
      const s = (await remoteControl(base, 'state')) as KState;
      setSt(s);
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [base]);

  useEffect(() => {
    getSources().then((l) => setSrc(l.find((x) => x.id === sourceId) ?? null)).catch(() => {});
    if (refId && !opened.current) {
      opened.current = true;
      remoteControl(refId, 'open')
        .then(() => toast(tr("Lecture lancée sur Kodi"), 'ok'))
        .catch((e: Error) => toast(e.message, 'err'));
    }
    void poll();
    const id = window.setInterval(() => void poll(), 1500);
    return () => window.clearInterval(id);
  }, [poll, refId, sourceId]);

  // Clavier / télécommande physique → Kodi
  useEffect(() => {
    const map: Record<string, string> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'select', Backspace: 'back', c: 'contextmenu', i: 'info', ' ': 'pause' };
    const on = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return back();
      const a = map[e.key];
      if (a) {
        e.preventDefault();
        void cmd(a);
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [cmd]);

  const pct = drag ?? (st.percentage ?? 0) / 100;

  return (
    <div className="remote">
      <div className="topbar solid" style={{ position: 'sticky' }}>
        <button className="icon-btn" onClick={() => back()} aria-label={tr("Retour")}><Icon name="arrow-left" /></button>
        <div className="topbar-title">{src?.name ?? 'Kodi'}</div>
        <span className={`status ${err ? 'err' : st.active ? 'ok' : 'wait'}`}>{err ? tr("Hors ligne") : st.active ? tr("En lecture") : tr("Connecté")}</span>
      </div>

      {err && <div className="form-msg err">{err}</div>}

      <div className="remote-np">
        {st.art ? <img src={art} alt="" /> : <div className="remote-np-ph" style={{ width: 74, height: 110, borderRadius: 12, background: 'var(--surface-3)', display: 'grid', placeItems: 'center', flex: 'none' }}><Icon name="tv" size={28} /></div>}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: '.72rem', fontWeight: 800, letterSpacing: '.1em', textTransform: 'uppercase', color: 'var(--text-3)' }}>{st.active ? tr("En cours sur Kodi") : tr("Rien en lecture")}</div>
          <div style={{ fontWeight: 800, fontSize: '1.1rem', marginTop: 4, lineHeight: 1.25 }}>{st.title ?? (st.active ? tr("Lecture") : tr("Utilise le pavé pour naviguer dans Kodi"))}</div>
          {st.active && st.total ? (
            <>
              <input
                type="range"
                min={0}
                max={1}
                step={0.001}
                value={pct}
                style={{ width: '100%', marginTop: 14 }}
                onChange={(e) => setDrag(+e.target.value)}
                onPointerUp={() => {
                  if (drag !== null) void cmd('seek', drag * 100);
                  setDrag(null);
                }}
                onKeyUp={() => {
                  if (drag !== null) void cmd('seek', drag * 100);
                  setDrag(null);
                }}
                aria-label={tr("Position")}
              />
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '.76rem', color: 'var(--text-3)', fontVariantNumeric: 'tabular-nums' }}>
                <span>{fmtClock(pct * st.total)}</span>
                <span>{fmtClock(st.total)}</span>
              </div>
            </>
          ) : null}
        </div>
      </div>

      <div className="remote-row">
        <button className="icon-btn" onClick={() => cmd('previous')} aria-label={tr("Précédent")}><Icon name="skip-back" /></button>
        <button className="icon-btn" onClick={() => cmd('seekRelative', -30)} aria-label={tr("-30 s")}><Icon name="replay" /></button>
        <button className="icon-btn" style={{ background: 'var(--accent-grad)', color: '#fff', width: 64, height: 64 }} onClick={() => cmd('pause')} aria-label="Lecture/Pause">
          <Icon name={st.playing ? 'pause' : 'play'} size={28} />
        </button>
        <button className="icon-btn" onClick={() => cmd('seekRelative', 30)} aria-label={tr("+30 s")}><Icon name="forward" /></button>
        <button className="icon-btn" onClick={() => cmd('next')} aria-label={tr("Suivant")}><Icon name="skip-fwd" /></button>
      </div>

      <div className="dpad">
        <button className="up" onClick={() => cmd('up')} aria-label={tr("Haut")}><Icon name="chevron-up" size={30} /></button>
        <button className="left" onClick={() => cmd('left')} aria-label={tr("Gauche")}><Icon name="chevron-left" size={30} /></button>
        <button className="ok" onClick={() => cmd('select')}>OK</button>
        <button className="right" onClick={() => cmd('right')} aria-label={tr("Droite")}><Icon name="chevron-right" size={30} /></button>
        <button className="down" onClick={() => cmd('down')} aria-label={tr("Bas")}><Icon name="chevron-down" size={30} /></button>
      </div>

      <div className="remote-row">
        <button className="icon-btn" onClick={() => cmd('back')} aria-label={tr("Retour")}><Icon name="back" /></button>
        <button className="icon-btn" onClick={() => cmd('home')} aria-label={tr("Accueil")}><Icon name="home" /></button>
        <button className="icon-btn" onClick={() => cmd('contextmenu')} aria-label={tr("Menu")}><Icon name="menu" /></button>
        <button className="icon-btn" onClick={() => cmd('info')} aria-label={tr("Infos")}><Icon name="info" /></button>
        <button className="icon-btn" onClick={() => cmd('stop')} aria-label="Stop"><Icon name="stop" /></button>
      </div>

      <div className="remote-row" style={{ paddingBottom: 'calc(var(--safe-bottom) + 24px)' }}>
        <button className="icon-btn" onClick={() => cmd('volumeDown')} aria-label={tr("Volume -")}><Icon name="minus" /></button>
        <button className="icon-btn" onClick={() => cmd('mute')} aria-label={tr("Muet")}><Icon name={st.muted ? 'volume-x' : 'volume'} /></button>
        <button className="icon-btn" onClick={() => cmd('volumeUp')} aria-label={tr("Volume +")}><Icon name="plus" /></button>
        <button className="icon-btn" onClick={() => cmd('subtitles')} aria-label={tr("Sous-titres")}><Icon name="cc" /></button>
        <button className="icon-btn" onClick={() => cmd('audio')} aria-label={tr("Piste audio")}><Icon name="music" /></button>
      </div>
      {typeof st.volume === 'number' && <div className="center muted" style={{ paddingBottom: 30, fontSize: '.8rem' }}>{tr("Volume")} {st.volume} %</div>}
    </div>
  );
}
