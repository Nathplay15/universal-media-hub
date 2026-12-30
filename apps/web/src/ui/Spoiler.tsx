import { useState } from 'react';
import type { MediaItem } from '@umh/types';
import { useSettings, useStore, watchedStore } from '../lib/store';
import { Icon } from './icons';
import { tr } from '../i18n';

/** Épisode pas encore vu, avec le réglage anti-spoiler : image et résumé cachés */
export function useSpoiler(it: MediaItem): boolean {
  const on = useSettings().blurSpoilers;
  const seen = useStore(watchedStore, (w) => w[it.id]);
  return on && it.type === 'episode' && !(seen ?? it.watched);
}

/** À la place d'un résumé caché. `button` : il se découvre d'un appui (pas dans une carte, déjà un bouton) */
export function HiddenText({ button, children }: { button?: boolean; children?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  if (open) return <>{children}</>;
  const text = <><Icon name="eye-off" size={15} /> {tr("Résumé caché")}</>;
  return button ? <button className="spoiler-text" onClick={() => setOpen(true)}>{text} · {tr("Afficher")}</button> : <span className="spoiler-text">{text}</span>;
}
