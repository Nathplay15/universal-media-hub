import { useState } from 'react';
import { haptic } from '../lib/theme';
import { Icon } from './icons';
import { tr } from '../i18n';

export function PinPad({ title, sub, onDone }: { title: string; sub?: string; onDone: (pin: string) => boolean | void }) {
  const [pin, setPin] = useState('');
  const [bad, setBad] = useState(false);
  const press = (d: string) => {
    haptic(6);
    const next = (pin + d).slice(0, 4);
    setBad(false);
    setPin(next);
    if (next.length === 4) {
      const ok = onDone(next);
      if (ok === false) {
        setBad(true);
        window.setTimeout(() => setPin(''), 350);
      }
    }
  };
  return (
    <div className="pin-pad">
      <Icon name="lock" size={34} />
      <h2>{title}</h2>
      {sub && <p className="page-sub">{sub}</p>}
      <div className={`pin-dots ${bad ? 'bad' : ''}`}>{[0, 1, 2, 3].map((i) => <span key={i} className={i < pin.length ? 'on' : ''} />)}</div>
      <div className="pin-keys">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map((k, i) =>
          k ? <button key={i} onClick={() => (k === '⌫' ? setPin((p) => p.slice(0, -1)) : press(k))} aria-label={k === '⌫' ? tr("Effacer") : k}>{k}</button> : <span key={i} />,
        )}
      </div>
    </div>
  );
}
