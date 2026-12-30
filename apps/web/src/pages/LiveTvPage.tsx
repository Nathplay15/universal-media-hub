import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Library, MediaItem } from '@umh/types';
import { dvr, genres as loadGenres, listItems, listLibraries, listRecordings, tvGuide } from '../direct/engine';
import type { GuideProgram, LiveTimer } from '../direct/types';
import { navigate, routes } from '../lib/router';
import { TopBar } from '../ui/Layout';
import { Icon } from '../ui/icons';
import { Img } from '../ui/Img';
import { Empty, Notice } from '../ui/Empty';
import { SkeletonList } from '../ui/Skeleton';
import { Card, usePress } from '../ui/Card';
import { Sheet, SheetItem } from '../ui/Sheet';
import { toast } from '../ui/toast';
import { favoritesStore, createStore, useStore } from '../lib/store';
import { hasReminder, remindersStore, toggleReminder } from '../lib/reminders';
import { hideChannels, liveStore, visibleChannels } from '../lib/liveTv';
import { multiAvailable } from '../lib/multiview';
import { useRecordsHere } from '../ui/Recordings';
import { forgetShow, recordShow, ruleOf, showRulesStore } from '../lib/showRecorder';
import { recorderReady, dropRecording, record, recorderStore, recordingOf } from '../lib/recorder';
import { CheckSheet, TeamsSheet, WordsSheet } from '../ui/LiveSheets';
import { setSetting, useSettings } from '../lib/store';
import { tr, locale } from '../i18n';

type View = 'list' | 'guide' | 'rec';
const viewStore = createStore<View>('umh_live_view', 'list', false);

const fmt = (t: number) => new Date(t).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
const dayLabel = (t: number) => {
  const d = new Date(t);
  const today = new Date();
  const diff = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) / 86400000);
  if (diff === 0) return tr("Aujourd'hui");
  if (diff === 1) return tr("Demain");
  if (diff === -1) return tr("Hier");
  return d.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'short' });
};

function Channel({ it }: { it: MediaItem }) {
  const press = usePress(it, () => navigate(routes.play(it.id)));
  const now = it.extra?.nowTitle as string | undefined;
  const next = it.extra?.nextTitle as string | undefined;
  return (
    <button className="tv-row" {...press}>
      <span className="tv-num">{it.channelNumber ?? ''}</span>
      <span className="tv-logo"><Img src={it.poster} fallback={<span>{it.title.slice(0, 3).toUpperCase()}</span>} /></span>
      <span className="tv-now">
        <div className="c">{it.title}</div>
        {now ? <div className="p">{now}{next ? <span className="muted"> {tr("· puis")} {next}</span> : null}</div> : <div className="p muted">{it.genres?.[0] ?? tr("En direct")}</div>}
        {it.progress !== undefined && <div className="bar"><div style={{ width: `${Math.min(100, it.progress * 100)}%` }} /></div>}
      </span>
      {it.favorite && <Icon name="bookmark-fill" size={16} style={{ color: 'var(--accent-2)' }} />}
    </button>
  );
}

/* ------------------------------------------------------------ Guide en grille */

const PX = 4.6; // pixels par minute
const ROW = 64;
const HOURS = 24;

function GuideGrid({ day, provider, channels, canRecord, onProgram, version }: { day: number; provider: string; channels: MediaItem[]; canRecord: boolean; onProgram: (ch: MediaItem, p: GuideProgram) => void; version: number }) {
  const [now, setNow] = useState(Date.now());
  const origin = useMemo(() => {
    if (!day) return Math.floor(Date.now() / 1800000) * 1800000 - 1800000;
    // Un autre jour : de 6 h du matin à 6 h le lendemain
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + day, 6).getTime();
  }, [day]);
  const end = origin + HOURS * 3600000;
  const [guide, setGuide] = useState<Record<string, GuideProgram[]> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const rem = useStore(remindersStore);
  const recs = useStore(recorderStore, (x) => x.list);
  const ids = useMemo(() => channels.map((c) => c.id), [channels]);

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    let off = false;
    setError(null);
    setGuide(null);
    tvGuide(provider, ids, origin, end)
      .then((g) => !off && setGuide(g))
      .catch((e: Error) => !off && setError(e.message));
    return () => {
      off = true;
    };
  }, [provider, ids, origin, end, version]);

  useLayoutEffect(() => {
    const el = scroller.current;
    // Un autre jour s'ouvre sur la soirée
    if (el && guide) el.scrollLeft = Math.max(0, ((day ? 14 * 60 : (now - origin) / 60000)) * PX - 70);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guide !== null, day]);

  const slots = useMemo(() => Array.from({ length: HOURS * 2 }, (_, i) => origin + i * 1800000), [origin]);
  const width = HOURS * 60 * PX;
  const x = (t: number) => ((Math.max(t, origin) - origin) / 60000) * PX;

  if (error) return <Notice>{error}</Notice>;
  if (!guide) return <SkeletonList count={10} />;
  const empty = !Object.values(guide).some((l) => l.length);

  return (
    <>
      {empty && <Notice>{tr("Aucun programme dans le guide pour ces chaînes. Ajoute l'adresse d'un guide XMLTV dans la source, ou configure le guide dans Jellyfin.")}</Notice>}
      <div className="epg" ref={scroller}>
        <div className="epg-inner" style={{ width: width + 92 }}>
          <div className="epg-head">
            <div className="epg-corner">{dayLabel(day ? origin : now)}</div>
            <div className="epg-times" style={{ width }}>
              {slots.map((t) => (
                <div key={t} className="epg-slot" style={{ left: x(t), width: 30 * PX }}>
                  {new Date(t).getHours() === 0 && new Date(t).getMinutes() === 0 ? <b>{dayLabel(t)} </b> : null}
                  {fmt(t)}
                </div>
              ))}
            </div>
          </div>
          <div className="epg-body">
            {!day && <div className="epg-now" style={{ left: 92 + x(now), height: channels.length * ROW }} />}
            {channels.map((ch) => (
              <div key={ch.id} className="epg-row" style={{ height: ROW }}>
                <button className="epg-ch" onClick={() => navigate(routes.play(ch.id))} aria-label={ch.title}>
                  <span className="tv-logo"><Img src={ch.poster} fallback={<span>{ch.title.slice(0, 3).toUpperCase()}</span>} /></span>
                  <span className="epg-chname">{ch.channelNumber ? `${ch.channelNumber} · ` : ''}{ch.title}</span>
                </button>
                <div className="epg-progs" style={{ width }}>
                  {(guide[ch.id] ?? []).map((p) => {
                    const left = x(p.start);
                    const w = Math.max(6, x(p.stop) - left - 3);
                    const live = p.start <= now && p.stop > now;
                    const past = p.stop <= now;
                    return (
                      <div key={p.id} role="button" tabIndex={0} className={`epg-prog ${live ? 'live' : ''} ${past && !p.replay ? 'past' : ''}`} style={{ left, width: w }} onClick={() => onProgram(ch, p)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onProgram(ch, p))}>
                        <span className="t">
                          {(p.timerId || p.seriesTimerId) && <span className="rec-dot" aria-label={tr("Enregistrement programmé")} />}
                          {recordingOf(recs, ch.id, p.start) && <span className="rec-dot" />}
                          {hasReminder(rem, ch.id, p) && <Icon name="bell" size={12} />}
                          {p.replay && <Icon name="rotate-ccw" size={12} />}
                          {p.title}
                        </span>
                        {w > 70 && <span className="s">{fmt(p.start)}{p.episodeTitle ? ` · ${p.episodeTitle}` : ''}</span>}
                        {live && <span className="pb" style={{ width: `${((now - p.start) / (p.stop - p.start)) * 100}%` }} />}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      {canRecord && <p className="muted" style={{ fontSize: '.78rem', margin: '10px var(--pad)' }}>{tr("Appuie sur un programme pour l'enregistrer ou être prévenu avant le début.")}</p>}
    </>
  );
}

export function ProgramSheet({ ch, p, canRecord, onClose, onChanged, provider, children }: { ch: MediaItem; p: GuideProgram; canRecord: boolean; onClose: () => void; onChanged: () => void; provider: string; children?: React.ReactNode }) {
  const now = Date.now();
  const live = p.start <= now && p.stop > now;
  const future = p.start > now;
  const rem = useStore(remindersStore);
  const reminded = hasReminder(rem, ch.id, p);
  const here = useRecordsHere(ch.id);
  const mine = useStore(recorderStore, (s) => recordingOf(s.list, ch.id, p.start));
  const rule = useStore(showRulesStore, (l) => ruleOf(l, ch.id, p.title));
  const act = async (fn: () => Promise<void>, ok: string) => {
    onClose();
    try {
      await fn();
      toast(ok, 'ok');
      onChanged();
    } catch (e) {
      toast((e as Error).message, 'err');
    }
  };
  const rec = async (series: boolean, cancel?: string) => {
    const d = await dvr(provider);
    if (!d) throw new Error(tr("Enregistrement indisponible"));
    if (cancel) await d.cancelTimer!(cancel, series);
    else await d.record!(p.id, series);
  };
  return (
    <Sheet onClose={onClose} label={p.title}>
      <div className="sheet-title" style={{ paddingBottom: 4 }}>{p.title}</div>
      <p className="muted" style={{ margin: '0 20px 8px', fontSize: '.85rem' }}>
        {dayLabel(p.start)} · {fmt(p.start)} – {fmt(p.stop)} · {ch.title}
        {p.episodeTitle ? <><br />{p.episodeTitle}</> : null}
      </p>
      {p.desc && <p style={{ margin: '0 20px 12px', fontSize: '.88rem', lineHeight: 1.45, color: 'var(--text-2)', maxHeight: 160, overflow: 'auto' }}>{p.desc}</p>}
      {children}
      {live && <SheetItem icon={<Icon name="play" size={20} />} label={tr("Regarder")} onClick={() => { onClose(); navigate(routes.play(ch.id)); }} />}
      {p.replay && <SheetItem icon={<Icon name="rotate-ccw" size={20} />} label={live ? tr("Revoir le programme depuis le début") : tr("Regarder en replay")} onClick={() => { onClose(); navigate(routes.play(p.replay!, live ? '&start=0' : '')); }} />}
      {!live && !future && !p.replay && <p className="muted" style={{ margin: '0 20px 14px', fontSize: '.86rem' }}>{tr("Ce programme est terminé et cette chaîne n'offre pas le replay.")}</p>}
      {future && <SheetItem icon={<Icon name="bell" size={20} />} label={reminded ? tr("Supprimer le rappel") : tr("Me prévenir 5 min avant")} active={reminded} onClick={() => { onClose(); void toggleReminder(ch.id, ch.title, p); }} />}
      {canRecord && p.stop > now && (p.timerId
        ? <SheetItem icon={<Icon name="x" size={20} />} danger label={tr("Annuler l'enregistrement")} onClick={() => void act(() => rec(false, p.timerId), tr("Enregistrement annulé"))} />
        : <SheetItem icon={<span className="rec-dot big" />} label={tr("Enregistrer")} onClick={() => void act(() => rec(false), tr("Enregistrement programmé"))} />)}
      {here && p.stop > now && (mine
        ? <SheetItem icon={<Icon name="x" size={20} />} danger label={mine.state === 'running' ? tr("Arrêter l'enregistrement") : tr("Annuler l'enregistrement")} onClick={() => void act(() => dropRecording(mine), mine.state === 'running' ? tr("Enregistrement gardé dans Téléchargements") : tr("Enregistrement annulé"))} />
        : <SheetItem icon={<span className="rec-dot big" />} label={tr("Enregistrer sur cet appareil")} onClick={() => { onClose(); void record(ch, { title: p.title, from: p.start, to: p.stop, desc: p.desc, margins: true }).catch((e: Error) => toast(e.message, 'err')); }} />)}
      {here && p.stop > now && (rule
        ? <SheetItem icon={<Icon name="x" size={20} />} danger label={tr("Ne plus enregistrer la série")} onClick={() => { onClose(); forgetShow(rule); toast(tr("Les épisodes déjà programmés restent dans Téléchargements"), 'info'); }} />
        : <SheetItem icon={<Icon name="layers" size={20} />} label={tr("Enregistrer toute la série sur cet appareil")} onClick={() => { onClose(); void recordShow(ch, p.title).then((n) => toast(n > 1 ? tr("{0} épisodes programmés. Les suivants s'ajouteront à chaque ouverture de l'app.", [n]) : tr("Série suivie : les prochains épisodes s'ajouteront à chaque ouverture de l'app."), 'ok', undefined, 6000)).catch((e: Error) => toast(e.message, 'err')); }} />)}
      {canRecord && p.isSeries && (p.seriesTimerId
        ? <SheetItem icon={<Icon name="x" size={20} />} danger label={tr("Ne plus enregistrer la série")} onClick={() => void act(() => rec(true, p.seriesTimerId), tr("Enregistrement de la série annulé"))} />
        : <SheetItem icon={<Icon name="layers" size={20} />} label={tr("Enregistrer la série")} onClick={() => void act(() => rec(true), tr("Tous les épisodes seront enregistrés"))} />)}
    </Sheet>
  );
}

/* ------------------------------------------------------------ Enregistrements */

function Recordings({ provider, version, onChanged }: { provider: string; version: number; onChanged: () => void }) {
  const [items, setItems] = useState<MediaItem[] | null>(null);
  const [timers, setTimers] = useState<LiveTimer[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setError(null);
    listRecordings(provider).then(setItems).catch((e: Error) => { setItems([]); setError(e.message); });
    dvr(provider).then((d) => d?.timers?.()).then((t) => setTimers(t ?? [])).catch(() => setTimers([]));
  }, [provider, version]);
  const cancel = async (t: LiveTimer) => {
    try {
      const d = await dvr(provider);
      await d?.cancelTimer?.(t.id, !!t.series);
      toast(tr("Enregistrement annulé"), 'ok');
      onChanged();
    } catch (e) {
      toast((e as Error).message, 'err');
    }
  };
  return (
    <div>
      {error && <Notice>{error}</Notice>}
      {timers.length > 0 && (
        <section className="section">
          <h2 className="section-title" style={{ padding: '0 var(--pad)' }}>{tr("Programmés")}</h2>
          {timers.map((t) => (
            <div key={t.id} className="list-item">
              <span className="rec-dot big" style={{ flex: 'none', margin: '0 4px' }} />
              <div className="list-body">
                <div className="list-title">{t.title}</div>
                <div className="list-sub">{t.series ? tr("Série · tous les épisodes") : `${dayLabel(t.start)} · ${fmt(t.start)} – ${fmt(t.stop)}`}{t.channelName ? ` · ${t.channelName}` : ''}{t.status === 'InProgress' ? tr(" · en cours") : ''}</div>
              </div>
              <button className="icon-btn" onClick={() => void cancel(t)} aria-label={tr("Annuler l'enregistrement")}><Icon name="x" size={19} /></button>
            </div>
          ))}
        </section>
      )}
      <section className="section">
        <h2 className="section-title" style={{ padding: '0 var(--pad)' }}>{tr("Enregistrés")}</h2>
        {!items && <SkeletonList count={4} />}
        {items && !items.length && <Empty icon="live" title={tr("Aucun enregistrement")} text={tr("Dans le guide, appuie sur un programme puis sur « Enregistrer ».")} />}
        {items && items.length > 0 && <div className="grid wide" style={{ padding: '0 var(--pad)' }}>{items.map((it) => <Card key={it.id} it={it} shape="landscape" />)}</div>}
      </section>
    </div>
  );
}

/* ------------------------------------------------------------ Page */

export default function LiveTvPage({ sourceId }: { sourceId?: string }) {
  const [libs, setLibs] = useState<Library[] | null>(null);
  const [src, setSrc] = useState<string | undefined>(sourceId);
  const [items, setItems] = useState<MediaItem[] | null>(null);
  const [groups, setGroups] = useState<string[]>([]);
  const [group, setGroup] = useState<string | undefined>();
  const [q, setQ] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [canRecord, setCanRecord] = useState(false);
  const [prog, setProg] = useState<{ ch: MediaItem; p: GuideProgram } | null>(null);
  const [version, setVersion] = useState(0);
  const view = useStore(viewStore);
  const favs = useStore(favoritesStore);
  const live = useStore(liveStore);
  const groupOn = useSettings().groupChannels;
  const [day, setDay] = useState(0);
  const [tool, setTool] = useState<'menu' | 'check' | 'teams' | 'words' | null>(null);
  const channels = useMemo(() => (items ? visibleChannels(items, groupOn) : null), [items, groupOn, live]);
  const hiddenCount = items?.filter((i) => live.hidden[i.id]).length ?? 0;

  useEffect(() => {
    listLibraries().then((l) => setLibs(l.filter((x) => x.type === 'channel'))).catch(() => setLibs([]));
  }, []);
  const lib = libs?.find((l) => l.provider === src) ?? libs?.[0];
  const provider = lib?.provider;

  useEffect(() => {
    if (!lib) return;
    setItems(null);
    setError(null);
    setGroup(undefined);
    listItems(lib.provider, lib.id, { limit: 20000 })
      .then((r) => setItems(r.items))
      .catch((e: Error) => setError(e.message));
    loadGenres(lib.provider, lib.id).then(setGroups).catch(() => setGroups([]));
    dvr(lib.provider).then((d) => setCanRecord(!!d)).catch(() => setCanRecord(false));
  }, [lib?.provider, lib?.id]);

  const filtered = useMemo(() => {
    let list = channels ?? [];
    if (group === '__hidden') list = (items ?? []).filter((i) => live.hidden[i.id]);
    else if (group === '__fav') list = list.filter((i) => favs[i.id] || (i.extra?.versions as string[] | undefined)?.some((v) => favs[v]));
    else if (group) list = list.filter((i) => i.genres?.includes(group));
    if (q) {
      const ql = q.toLowerCase();
      list = list.filter((i) => i.title.toLowerCase().includes(ql) || String(i.extra?.nowTitle ?? '').toLowerCase().includes(ql));
    }
    return list.slice(0, 600);
  }, [items, channels, live, group, q, favs]);
  const gridChannels = useMemo(() => filtered.slice(0, 150), [filtered]);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  if (libs && !libs.length) {
    return (
      <div>
        <TopBar back title={tr("TV en direct")} />
        <Empty icon="live" title={tr("Aucune source TV")} text={tr("Ajoute une playlist M3U ou un compte Xtream pour regarder la télévision en direct, avec guide des programmes.")}>
          <button className="btn btn-accent" onClick={() => navigate(routes.settings('add') + '?type=iptv')}><Icon name="plus" size={18} /> {tr("Ajouter une source TV")}</button>
        </Empty>
      </div>
    );
  }

  const v: View = view === 'rec' && !canRecord ? 'list' : view;
  return (
    <div>
      <TopBar back title={tr("TV en direct")} right={<button className="icon-btn" onClick={() => setTool('menu')} aria-label={tr("Outils de la TV en direct")}><Icon name="more-v" /></button>} />
      <h1 className="page-title">{tr("TV en direct")}</h1>
      {libs && libs.length > 1 && (
        <div className="chip-row" style={{ marginTop: 10 }}>
          {libs.map((l) => <button key={`${l.provider}:${l.id}`} className={`chip ${lib === l ? 'active' : ''}`} onClick={() => setSrc(l.provider)}>{l.sourceName ?? l.name}</button>)}
        </div>
      )}
      <div className="segmented live-tabs" style={{ margin: '12px 0 0' }}>
        <button className={v === 'list' ? 'active' : ''} onClick={() => viewStore.set('list')}><Icon name="list" size={16} /> {tr("Chaînes")}</button>
        <button className={v === 'guide' ? 'active' : ''} onClick={() => viewStore.set('guide')}><Icon name="grid" size={16} /> {tr("Guide")}</button>
        {canRecord && <button className={v === 'rec' ? 'active' : ''} onClick={() => viewStore.set('rec')}><span className="rec-dot" /> {tr("Enregistrements")}</button>}
      </div>
      {v !== 'rec' && (
        <>
          <div className="searchbar" style={{ marginTop: 12, height: 46 }}>
            <Icon name="search" size={18} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Chaîne ou programme…")} />
          </div>
          <div className="chip-row" style={{ marginTop: 12, marginBottom: 8 }}>
            <button className={`chip ${!group ? 'active' : ''}`} onClick={() => setGroup(undefined)}>{tr("Toutes ·")} {channels?.length ?? '…'}</button>
            <button className={`chip ${group === '__fav' ? 'active' : ''}`} onClick={() => setGroup('__fav')}><Icon name="bookmark" size={14} /> {tr("Favorites")}</button>
            {groups.slice(0, 80).map((g) => <button key={g} className={`chip ${group === g ? 'active' : ''}`} onClick={() => setGroup(g)}>{g}</button>)}
            {hiddenCount > 0 && <button className={`chip ${group === '__hidden' ? 'active' : ''}`} onClick={() => setGroup('__hidden')}><Icon name="eye-off" size={14} /> {tr("Masquées")} {hiddenCount}</button>}
          </div>
        </>
      )}
      {error && <Notice>{error}</Notice>}
      {v !== 'rec' && !items && !error && <SkeletonList count={12} />}
      {v !== 'rec' && items && filtered.length === 0 && <Empty icon="live" title={tr("Aucune chaîne")} text={group === '__fav' ? tr("Appuie longuement sur une chaîne pour l'ajouter à tes favorites.") : tr("Aucune chaîne ne correspond.")} />}
      {v === 'list' && <div>{filtered.map((it) => <Channel key={it.id} it={it} />)}</div>}
      {v === 'guide' && provider && items && gridChannels.length > 0 && (
        <>
          {filtered.length > gridChannels.length && <p className="muted" style={{ fontSize: '.8rem', margin: '0 var(--pad) 8px' }}>{tr("Guide limité aux {0} premières chaînes : filtre par groupe ou recherche.", [gridChannels.length])}</p>}
          <div className="guide-days">
            <button className="icon-btn" disabled={day <= -7} onClick={() => setDay(day - 1)} aria-label={tr("Jour précédent")}><Icon name="chevron-left" size={20} /></button>
            <button className="chip active" onClick={() => setDay(0)}>{dayLabel(Date.now() + day * 86400_000)}</button>
            <button className="icon-btn" disabled={day >= 7} onClick={() => setDay(day + 1)} aria-label={tr("Jour suivant")}><Icon name="chevron-right" size={20} /></button>
          </div>
          <GuideGrid day={day} provider={provider} channels={gridChannels} canRecord={canRecord} version={version} onProgram={(ch, p) => setProg({ ch, p })} />
        </>
      )}
      {v === 'rec' && provider && <Recordings provider={provider} version={version} onChanged={refresh} />}
      {tool === 'menu' && (
        <Sheet onClose={() => setTool(null)} label={tr("Outils de la TV en direct")}>
          <div className="sheet-title">{tr("TV en direct")}</div>
          {multiAvailable() && <SheetItem icon={<Icon name="grid" />} label={tr("Mosaïque (2 à 4 chaînes)")} onClick={() => { setTool(null); navigate('/multi'); }} />}
          <SheetItem icon={<Icon name="star" />} label={tr("Mes équipes")} onClick={() => setTool('teams')} />
          <SheetItem icon={<Icon name="film" />} label={tr("Films de ce soir")} onClick={() => { setTool(null); navigate('/tonight'); }} />
          {recorderReady() && <SheetItem icon={<span className="rec-dot big" />} label={tr("Enregistrer par mot-clé")} onClick={() => setTool('words')} />}
          <SheetItem icon={<Icon name="check-circle" />} label={tr("Vérifier les chaînes")} right={String(filtered.length)} onClick={() => setTool('check')} />
          <SheetItem icon={<Icon name="layers" />} label={tr("Réunir les versions SD, HD et 4K")} active={groupOn} right={groupOn ? tr("Activé") : tr("Désactivé")} onClick={() => setSetting('groupChannels', !groupOn)} />
          {hiddenCount > 0 && <SheetItem icon={<Icon name="eye" />} label={tr("Réafficher toutes les chaînes masquées")} right={String(hiddenCount)} onClick={() => { setTool(null); setGroup(undefined); hideChannels((items ?? []).filter((i) => live.hidden[i.id]), false); }} />}
        </Sheet>
      )}
      {tool === 'check' && <CheckSheet channels={filtered} onClose={() => setTool(null)} />}
      {tool === 'teams' && <TeamsSheet onClose={() => setTool(null)} />}
      {tool === 'words' && <WordsSheet onClose={() => setTool(null)} />}
      {prog && provider && <ProgramSheet ch={prog.ch} p={prog.p} provider={provider} canRecord={canRecord && !/@/.test(prog.p.id)} onClose={() => setProg(null)} onChanged={refresh} />}
    </div>
  );
}
