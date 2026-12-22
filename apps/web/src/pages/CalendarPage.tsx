import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../App';
import { getSources, upcomingEpisodes } from '../direct/engine';
import type { DirectSource } from '../direct/vault';
import { ArrClient, isArr, type ArrKind, type ArrEntry, type ArrLookup } from '../direct/providers/arr';
import { navigate, routes } from '../lib/router';
import { haptic } from '../lib/theme';
import { Empty, Notice } from '../ui/Empty';
import { Img } from '../ui/Img';
import { TopBar } from '../ui/Layout';
import { Icon } from '../ui/icons';
import { toast } from '../ui/toast';
import { tr, locale } from '../i18n';
import { traktCalendar, traktConnected } from '../lib/trakt';
import { buildIcs } from '../lib/ics';
import { Capacitor } from '@capacitor/core';
import { Downloads } from '../plugins';

type Tab = 'upcoming' | 'add';

/** Agenda Sonarr / Radarr : sorties à venir, et ajout de séries ou de films */
export default function CalendarPage() {
  const { sources } = useApp();
  const [all, setAll] = useState<DirectSource[] | null>(null);
  const [tab, setTab] = useState<Tab>('upcoming');
  useEffect(() => {
    getSources().then(setAll).catch(() => setAll([]));
  }, [sources]);
  const clients = useMemo(() => (all ?? []).filter((s) => isArr(s.type) && s.enabled).map((s) => new ArrClient(s)), [all]);
  // Serveurs qui connaissent les prochains épisodes (Jellyfin, Emby)
  const media = (all ?? []).some((s) => (s.type === 'jellyfin' || s.type === 'emby') && s.enabled);

  if (!all) return <div className="page"><TopBar back title={tr("Agenda")} /><div className="center" style={{ padding: 60 }}><div className="spinner" /></div></div>;
  const trakt = traktConnected();
  if (!clients.length && !trakt && !media)
    return (
      <div className="page">
        <TopBar back title={tr("Agenda")} />
        <Empty icon="clock" title={tr("Connecte Sonarr ou Radarr")} text={tr("Ajoute ton serveur Sonarr (séries) ou Radarr (films) pour voir les prochaines sorties et ajouter des titres.")}>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-accent" onClick={() => navigate(routes.settings('add') + '?type=sonarr')}><Icon name="plus" size={18} /> Sonarr</button>
            <button className="btn btn-accent" onClick={() => navigate(routes.settings('add') + '?type=radarr')}><Icon name="plus" size={18} /> Radarr</button>
          </div>
        </Empty>
      </div>
    );
  return (
    <div className="page">
      <TopBar back title={tr("Agenda")} />
      <h1 className="page-title">{tr("Agenda")}</h1>
      <p className="page-sub">{[...clients.map((c) => c.source.name), trakt ? 'Trakt' : '', media ? tr("Tes séries") : ''].filter(Boolean).join(' · ')}</p>
      {clients.length > 0 && <div style={{ padding: '14px var(--pad) 4px' }}>
        <div className="segmented" style={{ width: '100%' }}>
          {([['upcoming', tr("À venir")], ['add', tr("Ajouter")]] as const).map(([v, l]) => (
            <button key={v} className={tab === v ? 'active' : ''} style={{ flex: 1 }} onClick={() => setTab(v)}>{l}</button>
          ))}
        </div>
      </div>}
      {tab === 'upcoming' || !clients.length ? <Upcoming clients={clients} trakt={trakt} media={media} /> : <AddTab clients={clients} />}
      <div style={{ height: 30 }} />
    </div>
  );
}

const KIND: Record<ArrKind, { icon: string; one: string; many: string; search: string; add: string }> = {
  sonarr: { icon: 'tv', one: tr("Épisode"), many: tr("Séries"), search: tr("Série à ajouter…"), add: tr("Ajoute une série") },
  radarr: { icon: 'film', one: tr("Film"), many: tr("Films"), search: tr("Film à ajouter…"), add: tr("Ajoute un film") },
  lidarr: { icon: 'music', one: tr("Album"), many: tr("Artistes"), search: tr("Artiste à ajouter…"), add: tr("Ajoute un artiste") },
  readarr: { icon: 'book-open', one: tr("Livre"), many: tr("Livres"), search: tr("Livre à ajouter…"), add: tr("Ajoute un livre") },
};
const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

function dayLabel(d: Date): string {
  const today = new Date();
  const tomorrow = new Date(Date.now() + 86400000);
  const yesterday = new Date(Date.now() - 86400000);
  if (dayKey(d) === dayKey(today)) return tr("Aujourd'hui");
  if (dayKey(d) === dayKey(tomorrow)) return tr("Demain");
  if (dayKey(d) === dayKey(yesterday)) return tr("Hier");
  return d.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' });
}

/** Prochaines sorties → fichier .ics ouvert dans l'agenda du téléphone (ou téléchargé dans le navigateur) */
async function exportIcs(list: ArrEntry[]): Promise<void> {
  const text = buildIcs(list.map((e) => ({ uid: `${e.key}-${e.date.slice(0, 10)}`, date: e.date, title: e.title, desc: e.sub })));
  const name = 'mediahub-agenda.ics';
  if (Capacitor.isNativePlatform()) {
    try {
      const r = await Downloads.saveFile({ name, text, mime: 'text/calendar' });
      await Downloads.openFile({ uri: r.uri, mime: 'text/calendar', title: tr("Ajouter à mon agenda") }).catch(() => Downloads.shareFile({ uri: r.uri, mime: 'text/calendar', title: name }));
    } catch (e) {
      toast((e as Error).message, 'err');
    }
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/calendar' }));
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

function Upcoming({ clients, trakt, media }: { clients: ArrClient[]; trakt: boolean; media: boolean }) {
  const [list, setList] = useState<ArrEntry[] | null>(null);
  const [errs, setErrs] = useState<string[]>([]);
  useEffect(() => {
    let alive = true;
    const jobs: Promise<ArrEntry[]>[] = clients.map((c) => c.calendar(30));
    const names = clients.map((c) => c.source.name);
    if (trakt) {
      // Séries suivies sur Trakt (sans doublon avec Sonarr)
      jobs.push(traktCalendar().then((l) => l.map((e, i) => ({ key: `t${i}`, kind: 'sonarr' as const, date: e.date!, title: e.title, sub: e.sub, hasFile: false, trakt: true }))));
      names.push('Trakt');
    }
    if (media) {
      // Prochains épisodes des séries de tes serveurs (Jellyfin) : fiche ouvrable
      jobs.push(upcomingEpisodes().then((groups) => groups.flatMap((g) => g.items.map((it, i) => ({
        key: `m${g.source}${i}`,
        kind: 'sonarr' as const,
        date: it.premiere,
        title: it.seriesTitle ?? it.title,
        sub: `${it.seasonNumber !== undefined && it.episodeNumber !== undefined ? `S${String(it.seasonNumber).padStart(2, '0')}E${String(it.episodeNumber).padStart(2, '0')} · ` : ''}${it.title}`,
        poster: it.poster ?? it.thumb,
        hasFile: false,
        ref: it.seriesId ?? it.id,
      })))));
      names.push(tr("Tes séries"));
    }
    void Promise.allSettled(jobs).then((rs) => {
      if (!alive) return;
      const ok = rs.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
      setErrs(rs.flatMap((r, i) => (r.status === 'rejected' ? [`${names[i]} : ${(r.reason as Error).message}`] : [])));
      const seen = new Set<string>();
      const dedup = ok.filter((e) => {
        const k = `${e.title.toLowerCase()}|${e.sub?.slice(0, 6)}|${e.date.slice(0, 10)}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
      setList(dedup.sort((a, b) => a.date.localeCompare(b.date)));
    });
    return () => {
      alive = false;
    };
  }, [clients, trakt, media]);
  const groups = useMemo(() => {
    const m = new Map<string, { label: string; items: ArrEntry[] }>();
    for (const e of list ?? []) {
      const d = new Date(e.date);
      const k = dayKey(d);
      if (!m.has(k)) m.set(k, { label: dayLabel(d), items: [] });
      m.get(k)!.items.push(e);
    }
    return [...m.values()];
  }, [list]);
  if (!list) return <div className="center" style={{ padding: 60 }}><div className="spinner" /></div>;
  return (
    <div>
      {errs.map((e) => <Notice key={e}>{e}</Notice>)}
      {list.length > 0 && (
        <div style={{ padding: '12px var(--pad) 0' }}>
          <button className="btn btn-soft btn-sm" onClick={() => void exportIcs(list)}><Icon name="clock" size={16} /> {tr("Ajouter à mon agenda")}</button>
        </div>
      )}
      {!list.length && !errs.length && <Empty icon="clock" title={tr("Rien de prévu")} text={tr("Aucune sortie dans les 30 prochains jours.")} />}
      {groups.map((g) => (
        <div key={g.label} className="cal-day">
          <h3 className="cal-day-title">{g.label}</h3>
          <div style={{ padding: '0 var(--pad)' }}>
          {g.items.map((e) => (
            <div key={e.key} className="list-item" style={{ margin: '0 0 6px', width: '100%', cursor: e.ref ? 'pointer' : undefined }} onClick={e.ref ? () => navigate(routes.item(e.ref!)) : undefined} tabIndex={e.ref ? 0 : undefined} role={e.ref ? 'button' : undefined} onKeyDown={e.ref ? (ev) => { if (ev.key === 'Enter') navigate(routes.item(e.ref!)); } : undefined}>
              <div className="list-thumb"><Img src={e.poster} fallback={<Icon name={KIND[e.kind].icon} size={18} />} /></div>
              <div className="list-body">
                <div className="list-title">{e.title}</div>
                <div className="list-sub">{[e.sub, e.kind === 'sonarr' ? new Date(e.date).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) : null].filter(Boolean).join(' · ')}</div>
              </div>
              {e.hasFile ? <span className="badge ok"><Icon name="check" size={12} strokeWidth={3} /> {tr("Disponible")}</span> : <span className="badge">{KIND[e.kind].one}</span>}
            </div>
          ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function AddTab({ clients }: { clients: ArrClient[] }) {
  const kinds = [...new Set(clients.map((c) => c.kind))];
  const [kind, setKind] = useState(kinds[0]);
  const [q, setQ] = useState('');
  const [res, setRes] = useState<ArrLookup[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const client = clients.find((c) => c.kind === kind)!;
  useEffect(() => {
    if (q.trim().length < 2) {
      setRes(null);
      return;
    }
    let alive = true;
    const h = setTimeout(() => {
      setBusy(true);
      setErr(null);
      client.lookup(q.trim()).then((r) => alive && setRes(r)).catch((e: Error) => alive && setErr(e.message)).finally(() => alive && setBusy(false));
    }, 400);
    return () => {
      alive = false;
      clearTimeout(h);
    };
  }, [q, client]);
  const add = async (r: ArrLookup) => {
    haptic();
    const key = `${r.title}${r.by ?? ''}${r.year}`;
    setAdding(key);
    try {
      await client.add(r);
      toast(tr("« {0} » ajouté, recherche lancée", [r.title]), 'ok');
      setRes((l) => l?.map((x) => (x === r ? { ...x, added: true } : x)) ?? null);
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setAdding(null);
    }
  };
  return (
    <div>
      {kinds.length > 1 && (
        <div className="chip-row" style={{ margin: '12px var(--pad) 0' }}>
          {kinds.map((k) => <button key={k} className={`chip ${k === kind ? 'active' : ''}`} onClick={() => setKind(k)}>{KIND[k].many}</button>)}
        </div>
      )}
      <div className="searchbar" style={{ margin: '12px var(--pad) 14px' }}>
        <Icon name="search" size={20} />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={KIND[kind].search} enterKeyHint="search" />
        {busy ? <div className="spinner sm" /> : q && <button onClick={() => setQ('')} aria-label={tr("Effacer")}><Icon name="x" size={18} /></button>}
      </div>
      {err && <Notice>{err}</Notice>}
      {res && !res.length && !busy && <Empty icon="search" title={tr("Aucun résultat")} text={tr("Essaie un autre titre (ou le titre original).")} />}
      <div style={{ padding: '0 var(--pad)' }}>
      {res?.map((r) => {
        const key = `${r.title}${r.by ?? ''}${r.year}`;
        return (
          <div key={key} className="list-item" style={{ margin: '0 0 6px', width: '100%', alignItems: 'flex-start' }}>
            <div className="list-thumb"><Img src={r.poster} fallback={<Icon name={KIND[r.kind].icon} size={18} />} /></div>
            <div className="list-body">
              <div className="list-title">{r.title}{r.year ? ` (${r.year})` : ''}</div>
              {r.by && <div className="list-sub">{r.by}</div>}
              {r.overview && <div className="list-sub" style={{ whiteSpace: 'normal', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{r.overview}</div>}
            </div>
            {r.added ? <span className="badge ok" style={{ alignSelf: 'center' }}><Icon name="check" size={12} strokeWidth={3} /> {tr("Ajouté")}</span> : (
              <button className="btn btn-soft btn-sm" style={{ alignSelf: 'center' }} disabled={adding === key} onClick={() => void add(r)}>{adding === key ? <div className="spinner sm" /> : <><Icon name="plus" size={16} /> {tr("Ajouter")}</>}</button>
            )}
          </div>
        );
      })}
      </div>
      {!res && !err && <Empty icon="plus" title={KIND[kind].add} text={tr("Elle est ajoutée avec ton dossier et ton profil de qualité par défaut, et la recherche démarre aussitôt.")} />}
    </div>
  );
}
