import { useEffect, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { getSources } from '../direct/engine';
import { findVersions } from '../lib/dupes';
import { useSettings } from '../lib/store';
import { navigate, routes } from '../lib/router';
import { Icon } from './icons';
import { tr } from '../i18n';

/** Le même titre ailleurs (autre serveur, autre qualité) : un appui ouvre cette version */
export function Versions({ it }: { it: MediaItem }) {
  const on = useSettings().groupDuplicates;
  const [list, setList] = useState<MediaItem[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    let off = false;
    setList([]);
    if (!on || (it.type !== 'movie' && it.type !== 'show')) return;
    void Promise.all([findVersions(it), getSources()]).then(([l, s]) => {
      if (off) return;
      setNames(Object.fromEntries(s.map((x) => [x.id, x.name])));
      setList(l);
    }).catch(() => {});
    return () => {
      off = true;
    };
  }, [it.id, on]); // eslint-disable-line react-hooks/exhaustive-deps
  if (list.length < 2) return null;
  return (
    <div className="versions">
      <span className="muted">{tr("Versions")}</span>
      <div className="chip-row">
        {list.map((v) => {
          const m = v.id === it.id ? it : v;
          return (
            <button key={v.id} className={`chip ${v.id === it.id ? 'active' : ''}`} onClick={() => v.id !== it.id && navigate(routes.item(v.id), true)}>
              {[names[v.provider], m.mediaInfo?.resolution, m.mediaInfo?.hdr ? 'HDR' : ''].filter(Boolean).join(' · ')}
              {v.progress ? <Icon name="play" size={13} /> : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
