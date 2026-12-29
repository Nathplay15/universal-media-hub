import { useEffect, useRef, useState } from 'react';
import { haptic } from '../lib/theme';
import { pinFailed, pinPassed, pinWait } from '../lib/pin';
import { Icon } from './icons';
import { tr } from '../i18n';

/** `guard` : ce que le code protège ; les essais ratés s'y comptent, avec une attente de plus en plus longue */
export function PinPad({ title, sub, onDone, guard }: { title: string; sub?: string; onDone: (pin: string) => boolean | void | Promise<boolean | void>; guard?: string }) {
  const [pin, setPin] = useState('');
  const [bad, setBad] = useState(false);
  const [wait, setWait] = useState(() => (guard ? pinWait(guard) : 0));
  const busy = useRef(false);
  useEffect(() => {
    if (!guard || !wait) return;
    const id = window.setInterval(() => setWait(pinWait(guard)), 500);
    return () => window.clearInterval(id);
  }, [guard, wait]);
  const press = async (d: string) => {
    if (busy.current || (guard && pinWait(guard))) return;
    haptic(6);
    const next = (pin + d).slice(0, 4);
    setBad(false);
    setPin(next);
    if (next.length < 4) return;
    busy.current = true;
    // Compté avant la vérification : fermer l'app pendant celle-ci n'offre pas d'essai gratuit
    if (guard) pinFailed(guard);
    const ok = await Promise.resolve(onDone(next)).catch(() => false);
    if (ok !== false) {
      if (guard) pinPassed(guard);
      busy.current = false;
      return;
    }
    setBad(true);
    if (guard) setWait(pinWait(guard));
    window.setTimeout(() => {
      setPin('');
      busy.current = false;
    }, 350);
  };
  const keys = useRef<HTMLDivElement>(null);
  const type = useRef(press);
  type.current = press;
  useEffect(() => {
    // Télécommande : on part du milieu du pavé, et ses touches chiffrées tapent le code directement
    if (document.documentElement.classList.contains('tv') || document.body.classList.contains('tv-nav')) keys.current?.querySelectorAll('button')[4]?.focus();
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea') || !/^[0-9]$/.test(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      void type.current(e.key);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  return (
    <div className="pin-pad">
      <Icon name="lock" size={34} />
      <h2>{title}</h2>
      {wait > 0 ? <p className="page-sub" role="alert">{tr("Trop d'essais. Réessaie dans {0} s", [wait])}</p> : sub && <p className="page-sub">{sub}</p>}
      <div className={`pin-dots ${bad ? 'bad' : ''}`}>{[0, 1, 2, 3].map((i) => <span key={i} className={i < pin.length ? 'on' : ''} />)}</div>
      <div ref={keys} className={`pin-keys ${wait > 0 ? 'off' : ''}`}>
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map((k, i) =>
          k ? <button key={i} aria-disabled={wait > 0} onClick={() => (k === '⌫' ? setPin((p) => p.slice(0, -1)) : void press(k))} aria-label={k === '⌫' ? tr("Effacer") : k}>{k}</button> : <span key={i} />,
        )}
      </div>
    </div>
  );
}
