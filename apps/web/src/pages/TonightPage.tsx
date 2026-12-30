import { useEffect, useMemo, useState } from 'react';
import { sourceNames } from '../lib/sourceNames';
import { tonightMovies, type TvMovie } from '../lib/tonight';
import { tmdbEnabled } from '../lib/tmdb';
import { locale, tr } from '../i18n';
import { navigate, routes } from '../lib/router';
import { Empty } from '../ui/Empty';
import { Icon } from '../ui/icons';
import { Img } from '../ui/Img';
import { TopBar } from '../ui/Layout';
import { SkeletonList } from '../ui/Skeleton';
import { SheetItem } from '../ui/Sheet';
import { ProgramSheet } from './LiveTvPage';

const clock = (t: number) => new Date(t).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });

/** Films de la soirée sur toutes les chaînes */
export default function TonightPage() {
  const [list, setList] = useState<TvMovie[] | null>(null);
  const [only, setOnly] = useState<'all' | 'good' | 'mine'>('all');
  const [open, setOpen] = useState<TvMovie | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    let off = false;
    void sourceNames().then((n) => !off && setNames(n));
    tonightMovies().then((l) => !off && setList(l)).catch(() => !off && setList([]));
    return () => {
      off = true;
    };
  }, []);
  const shown = useMemo(() => (list ?? []).filter((m) => (only === 'all' ? true : only === 'mine' ? !!m.owned : (m.rating ?? 0) >= 7)), [list, only]);
  return (
    <div>
      <TopBar back title={tr("Films de ce soir")} />
      <h1 className="page-title">{tr("Films de ce soir")}</h1>
      <div className="chip-row" style={{ margin: '12px 0' }}>
        {([['all', tr("Tous")], ['good', tr("Bien notés")], ['mine', tr("Déjà sur mes serveurs")]] as const).map(([k, l]) => <button key={k} className={`chip ${only === k ? 'active' : ''}`} aria-pressed={only === k} onClick={() => setOnly(k)}>{l}</button>)}
      </div>
      {!tmdbEnabled() && <p className="page-sub">{tr("Avec une clé TMDB (gratuite, dans les Réglages), chaque film a sa note et son affiche.")}</p>}
      {!list && <SkeletonList count={8} />}
      {list && !shown.length && <Empty icon="live" title={tr("Aucun film trouvé")} text={list.length ? tr("Aucun film ne correspond à ce choix ce soir.") : tr("Le guide TV de tes chaînes n'annonce aucun film ce soir.")} />}
      <div className="list">
        {shown.map((m) => (
          <button key={`${m.channel.id}${m.program.start}`} className="list-item" onClick={() => setOpen(m)}>
            <div className="list-thumb wish-poster"><Img src={m.poster ?? m.channel.poster} fallback={<Icon name="film" size={20} />} /></div>
            <div className="list-body">
              <div className="list-title">{m.program.title}</div>
              <div className="list-sub">{clock(m.program.start)} · {m.channel.title}{m.year ? ` · ${m.year}` : ''}</div>
              {m.owned && <div className="list-sub" style={{ color: 'var(--accent-text, var(--accent))' }}><Icon name="check" size={13} /> {tr("Déjà sur {0}", [names[m.owned.provider] ?? tr("tes serveurs")])}</div>}
            </div>
            {m.rating ? <div className="list-right"><span className="star"><Icon name="star" size={14} /> {m.rating.toFixed(1)}</span></div> : null}
          </button>
        ))}
      </div>
      {open && (
        <ProgramSheet ch={open.channel} p={open.program} provider={open.channel.provider} canRecord={false} onClose={() => setOpen(null)} onChanged={() => {}}>
          {open.owned && <SheetItem icon={<Icon name="film" size={20} />} label={tr("Voir la fiche sur {0} (sans pub)", [names[open.owned.provider] ?? tr("tes serveurs")])} onClick={() => { const o = open.owned!; setOpen(null); navigate(routes.item(o.id)); }} />}
        </ProgramSheet>
      )}
    </div>
  );
}
