import { useEffect, useState } from 'react';
import type { Library, MediaItem } from '@umh/types';
import { listItems, tvGuide } from '../direct/engine';
import type { GuideProgram } from '../direct/types';
import { Row } from './Row';
import { tr, locale } from '../i18n';
import { tonightPick } from '../lib/discover';
import { navigate } from '../lib/router';

let memo: { key: string; at: number; items: MediaItem[] } | null = null;

const hhmm = (t: number) => new Date(t).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });

/** « Ce soir à la télé » : le programme phare de chaque chaîne (guide de la TV en direct) */
export function TonightRow({ libraries }: { libraries: Library[] }) {
  const libs = libraries.filter((l) => l.type === 'channel').slice(0, 2);
  const key = libs.map((l) => `${l.provider}:${l.id}`).join('|');
  const [items, setItems] = useState<MediaItem[]>(memo?.key === key ? memo.items : []);
  useEffect(() => {
    if (!libs.length) return;
    if (memo && memo.key === key && Date.now() - memo.at < 15 * 60_000) return;
    let off = false;
    (async () => {
      const now = Date.now();
      const end = new Date(now);
      end.setHours(23, 59, 0, 0);
      const out: MediaItem[] = [];
      for (const l of libs) {
        const chans = (await listItems(l.provider, l.id, { limit: 60 }).catch(() => ({ items: [] as MediaItem[] }))).items.filter((c) => c.type === 'channel');
        if (!chans.length) continue;
        const guide = await tvGuide(l.provider, chans.map((c) => c.id), now - 3 * 3600_000, end.getTime()).catch(() => ({}) as Record<string, GuideProgram[]>);
        for (const c of chans) {
          const p = tonightPick(guide[c.id] ?? [], now);
          if (!p) continue;
          const live = p.start <= now && p.stop > now;
          out.push({ ...c, title: p.title, overview: p.desc ?? c.overview, extra: { ...c.extra, nowTitle: `${c.title} · ${live ? tr("En ce moment") : hhmm(p.start)}` } });
          if (out.length >= 20) break;
        }
      }
      memo = { key, at: Date.now(), items: out };
      if (!off) setItems(out);
    })();
    return () => {
      off = true;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Row title={tr("Ce soir à la télé")} items={items} shape="landscape" more={{ label: tr("Films de ce soir"), onClick: () => navigate('/tonight') }} />;
}
