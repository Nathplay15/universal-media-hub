import { useRef } from 'react';
import { Sheet } from './Sheet';
import { setSetting, useSettings } from '../lib/store';
import { EQ_BANDS, EQ_MAX, EQ_PRESETS, setEqGain, setEqPreset } from '../lib/equalizer';
import { tr } from '../i18n';

const H = 180;
const fmtHz = (f: number) => (f >= 1000 ? `${f / 1000}k` : `${f}`);
const fmtDb = (g: number) => `${g > 0 ? '+' : g < 0 ? '−' : ''}${Math.abs(g)}`;
const yOf = (g: number) => (1 - (g + EQ_MAX) / (2 * EQ_MAX)) * H;

/** Courbe lissée passant par les réglages des bandes (Catmull-Rom → Bézier) */
function curve(gains: number[]): string {
  const pts = gains.map((g, i) => [(i + 0.5) * 100, yOf(g)] as const);
  const all = [[0, pts[0][1]] as const, ...pts, [1000, pts[pts.length - 1][1]] as const];
  let d = `M ${all[0][0]} ${all[0][1]}`;
  for (let i = 0; i < all.length - 1; i++) {
    const p0 = all[Math.max(0, i - 1)], p1 = all[i], p2 = all[i + 1], p3 = all[Math.min(all.length - 1, i + 2)];
    d += ` C ${p1[0] + (p2[0] - p0[0]) / 6} ${p1[1] + (p2[1] - p0[1]) / 6}, ${p2[0] - (p3[0] - p1[0]) / 6} ${p2[1] - (p3[1] - p1[1]) / 6}, ${p2[0]} ${p2[1]}`;
  }
  return d;
}

function Band({ i, gain, disabled }: { i: number; gain: number; disabled: boolean }) {
  const track = useRef<HTMLDivElement>(null);
  const fromY = (clientY: number) => {
    const r = track.current!.getBoundingClientRect();
    const v = (1 - (clientY - r.top) / r.height) * 2 * EQ_MAX - EQ_MAX;
    setEqGain(i, v);
  };
  return (
    <div className="eq-band">
      <div className="eq-val">{fmtDb(gain)}</div>
      <div
        ref={track}
        className="eq-track"
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={tr("{0} Hz", [fmtHz(EQ_BANDS[i])])}
        aria-valuemin={-EQ_MAX}
        aria-valuemax={EQ_MAX}
        aria-valuenow={gain}
        aria-orientation="vertical"
        onPointerDown={(e) => {
          if (disabled) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          fromY(e.clientY);
        }}
        onPointerMove={(e) => {
          if (!disabled && e.currentTarget.hasPointerCapture(e.pointerId)) fromY(e.clientY);
        }}
        onDoubleClick={() => !disabled && setEqGain(i, 0)}
        onKeyDown={(e) => {
          // Haut/bas règle la bande (télécommande, clavier) ; gauche/droite passe à la bande voisine
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            e.stopPropagation();
            setEqGain(i, gain + (e.key === 'ArrowUp' ? 1 : -1));
          }
        }}
      >
        <div className="eq-zero" />
        <div className="eq-fill" style={gain >= 0 ? { bottom: H / 2, height: (gain / EQ_MAX) * (H / 2) } : { top: H / 2, height: (-gain / EQ_MAX) * (H / 2) }} />
        <div className="eq-knob" style={{ top: yOf(gain) }} />
      </div>
      <div className="eq-hz">{fmtHz(EQ_BANDS[i])}</div>
    </div>
  );
}

export function EqualizerSheet({ onClose }: { onClose: () => void }) {
  const s = useSettings();
  const off = !s.eqEnabled;
  return (
    <Sheet onClose={onClose} label={tr("Égaliseur")} wide>
      <div style={{ display: 'flex', alignItems: 'center', padding: '6px 20px 10px' }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 800, fontSize: '1.1rem' }}>{tr("Égaliseur")}</div>
          <div className="muted" style={{ fontSize: '.8rem' }}>{tr("Musique uniquement · s'applique à toutes tes sources")}</div>
        </div>
        <button role="switch" aria-checked={s.eqEnabled} aria-label={tr("Activer l'égaliseur")} className={`switch ${s.eqEnabled ? 'on' : ''}`} onClick={() => setSetting('eqEnabled', !s.eqEnabled)} />
      </div>
      <div className="chip-row" style={{ paddingBottom: 10 }}>
        {EQ_PRESETS.map((p) => (
          <button key={p.id} className={`chip ${s.eqPreset === p.id ? 'active' : ''}`} onClick={() => { setEqPreset(p.id); if (off) setSetting('eqEnabled', true); }}>{p.label()}</button>
        ))}
        {s.eqPreset === 'custom' && <span className="chip active">{tr("Personnalisé")}</span>}
      </div>
      <div className={`eq ${off ? 'off' : ''}`}>
        <svg className="eq-curve" viewBox={`0 0 1000 ${H}`} preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="eqfill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--accent)" stopOpacity=".35" />
              <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={`${curve(s.eqGains)} L 1000 ${H} L 0 ${H} Z`} fill="url(#eqfill)" />
          <path d={curve(s.eqGains)} fill="none" stroke="var(--accent-2)" strokeWidth="3" vectorEffect="non-scaling-stroke" />
        </svg>
        {EQ_BANDS.map((_, i) => <Band key={i} i={i} gain={s.eqGains[i] ?? 0} disabled={off} />)}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 20px 6px', opacity: off ? 0.45 : 1 }}>
        <span style={{ fontSize: '.86rem', fontWeight: 650, minWidth: 74 }}>{tr("Préampli")}</span>
        <input type="range" min={-12} max={6} step={0.5} value={s.eqPreamp} disabled={off} onChange={(e) => setSetting('eqPreamp', Number(e.target.value))} aria-label={tr("Préampli")} style={{ flex: 1 }} />
        <span className="muted" style={{ fontSize: '.82rem', minWidth: 52, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{fmtDb(s.eqPreamp)} dB</span>
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '4px 20px 16px' }}>
        <button className="btn btn-sm btn-soft" disabled={off} onClick={() => { setEqPreset('flat'); setSetting('eqPreamp', 0); }}>{tr("Réinitialiser")}</button>
      </div>
    </Sheet>
  );
}
