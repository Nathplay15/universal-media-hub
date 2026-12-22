import { noteError } from '../lib/diag';
import { readableError } from '../direct/http';
import { useStore } from '../lib/store';
import { Icon } from './icons';

interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'ok' | 'err';
  action?: { label: string; run: () => void };
}

const toastStore = { s: [] as Toast[], subs: new Set<() => void>() };
const store = {
  get: () => toastStore.s,
  set: (n: Toast[] | ((p: Toast[]) => Toast[])) => {
    toastStore.s = typeof n === 'function' ? n(toastStore.s) : n;
    toastStore.subs.forEach((f) => f());
  },
  subscribe: (f: () => void) => {
    toastStore.subs.add(f);
    return () => toastStore.subs.delete(f);
  },
};

let seq = 1;

export function toast(text: string, kind: Toast['kind'] = 'info', action?: Toast['action'], ms = 3200): void {
  if (kind === 'err') noteError(text);
  const id = seq++;
  store.set((t) => [...t.slice(-2), { id, text: kind === 'err' ? readableError(text) : text, kind, action }]);
  window.setTimeout(() => store.set((t) => t.filter((x) => x.id !== id)), action ? ms + 2000 : ms);
}

export function Toasts() {
  const list = useStore(store);
  if (!list.length) return null;
  return (
    <div className="toasts" role="status" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>
          <Icon name={t.kind === 'err' ? 'alert' : t.kind === 'ok' ? 'check-circle' : 'info'} size={19} />
          <span>{t.text}</span>
          {t.action && (
            <button
              className="act"
              onClick={() => {
                t.action!.run();
                store.set((x) => x.filter((y) => y.id !== t.id));
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
