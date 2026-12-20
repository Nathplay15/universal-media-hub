import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../App';
import { getSources } from '../direct/engine';
import type { DirectSource } from '../direct/vault';
import {
  MEDIA_STATUS,
  SeerrClient,
  requestLabel,
  statusLabel,
  type SeerrDetails,
  type SeerrMediaType,
  type SeerrRequest,
  type SeerrResult,
} from '../direct/providers/seerr';
import { navigate, routes } from '../lib/router';
import { openExternal, serviceSearchUrl } from '../lib/external';
import { haptic } from '../lib/theme';
import { Empty, Notice } from '../ui/Empty';
import { Img } from '../ui/Img';
import { TopBar } from '../ui/Layout';
import { Section } from '../ui/Row';
import { Sheet } from '../ui/Sheet';
import { Icon } from '../ui/icons';
import { toast } from '../ui/toast';
import { tr } from '../i18n';

type Tab = 'discover' | 'search' | 'requests';

const ROWS: { kind: Parameters<SeerrClient['discover']>[0]; title: string }[] = [
  { kind: 'trending', title: tr("Tendances") },
  { kind: 'movies', title: tr("Films populaires") },
  { kind: 'tv', title: tr("Séries populaires") },
  { kind: 'upcoming-movies', title: tr("Films à venir") },
  { kind: 'upcoming-tv', title: tr("Séries à venir") },
];

export default function RequestsPage({ tab: initialTab, q: initialQ }: { tab?: string; q?: string }) {
  const { sources } = useApp();
  const [all, setAll] = useState<DirectSource[] | null>(null);
  const [tab, setTab] = useState<Tab>((initialTab as Tab) || 'discover');
  const [open, setOpen] = useState<{ type: SeerrMediaType; id: number; preview?: SeerrResult } | null>(null);

  useEffect(() => {
    getSources().then(setAll).catch(() => setAll([]));
  }, [sources]);

  const src = all?.find((s) => s.type === 'jellyseerr' && s.enabled);
  const client = useMemo(() => (src ? new SeerrClient(src) : null), [src?.id, src?.baseUrl, src?.token]);

  if (!all) return <div className="page"><TopBar back title={tr("Demandes")} /><div className="center" style={{ padding: 60 }}><div className="spinner" /></div></div>;
  if (!client) {
    return (
      <div className="page">
        <TopBar back title={tr("Demandes")} />
        <Empty icon="sparkles" title={tr("Connecte Jellyseerr")} text={tr("Ajoute ton serveur Jellyseerr ou Overseerr pour découvrir les nouveautés et demander des films ou séries.")}>
          <button className="btn btn-accent" onClick={() => navigate(routes.settings('add') + '?type=jellyseerr')}><Icon name="plus" size={18} /> {tr("Ajouter Jellyseerr")}</button>
        </Empty>
      </div>
    );
  }

  const openItem = (r: SeerrResult) => {
    haptic();
    if (r.mediaType === 'person') return;
    setOpen({ type: r.mediaType, id: r.id, preview: r });
  };

  return (
    <div className="page">
      <TopBar back title={tr("Demandes")} />
      <h1 className="page-title">{tr("Demandes")}</h1>
      <p className="page-sub">{tr("Découvre et demande ce qui manque à ta bibliothèque ·")} {src?.name}</p>
      <div style={{ padding: '14px var(--pad) 4px' }}>
        <div className="segmented" style={{ width: '100%' }}>
          {([['discover', tr("Découvrir")], ['search', tr("Rechercher")], ['requests', tr("Suivi")]] as const).map(([v, l]) => (
            <button key={v} className={tab === v ? 'active' : ''} style={{ flex: 1 }} onClick={() => setTab(v)}>{l}</button>
          ))}
        </div>
      </div>
      {tab === 'discover' && ROWS.map((r) => <DiscoverRow key={r.kind} client={client} kind={r.kind} title={r.title} onOpen={openItem} />)}
      {tab === 'search' && <SearchTab client={client} onOpen={openItem} initial={initialQ} />}
      {tab === 'requests' && <RequestsTab client={client} onOpen={(type, id) => setOpen({ type, id })} />}
      {open && <DetailSheet client={client} target={open} onClose={() => setOpen(null)} />}
      <div style={{ height: 30 }} />
    </div>
  );
}

function SeerrCard({ r, onOpen, grid }: { r: SeerrResult; onOpen: (r: SeerrResult) => void; grid?: boolean }) {
  const st = statusLabel(r.status);
  return (
    <button className="card" style={grid ? { width: 'auto' } : undefined} onClick={() => onOpen(r)} aria-label={r.title}>
      <div className="card-media">
        <Img src={r.poster} alt="" fallback={<div className="card-fallback"><Icon name={r.mediaType === 'tv' ? 'tv' : 'film'} size={30} /><span>{r.title}</span></div>} />
        <div className="card-badge-tl"><span className="badge">{r.mediaType === 'tv' ? tr("SÉRIE") : 'FILM'}</span></div>
        {st.tone !== 'none' && (
          <div className="card-badge-tr">
            <span className={`badge ${st.tone === 'ok' ? 'ok' : st.tone === 'accent' ? 'accent' : 'warn'}`} title={st.text}>
              <Icon name={st.tone === 'ok' ? 'check' : 'clock'} size={12} strokeWidth={3} />
            </span>
          </div>
        )}
      </div>
      <div className="card-title">{r.title}</div>
      <div className="card-sub">{[r.year, r.rating ? `★ ${r.rating.toFixed(1)}` : null].filter(Boolean).join(' · ')}</div>
    </button>
  );
}

function SkeletonRow() {
  return (
    <div className="row-scroll">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="card"><div className="card-media skeleton" /><div className="skeleton" style={{ height: 12, marginTop: 8, borderRadius: 6, width: '80%' }} /></div>
      ))}
    </div>
  );
}

function DiscoverRow({ client, kind, title, onOpen }: { client: SeerrClient; kind: Parameters<SeerrClient['discover']>[0]; title: string; onOpen: (r: SeerrResult) => void }) {
  const [items, setItems] = useState<SeerrResult[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    setItems(null);
    setErr(null);
    client.discover(kind, 1).then((l) => alive && setItems(l)).catch((e: Error) => alive && setErr(e.message));
    return () => {
      alive = false;
    };
  }, [client, kind]);

  // Chargement de la page suivante quand on arrive au bout de la rangée
  const onScroll = () => {
    const el = ref.current;
    if (!el || more || !items || page >= 5) return;
    if (el.scrollLeft + el.clientWidth > el.scrollWidth - 300) {
      setMore(true);
      client
        .discover(kind, page + 1)
        .then((l) => {
          const seen = new Set(items.map((x) => `${x.mediaType}${x.id}`));
          setItems([...items, ...l.filter((x) => !seen.has(`${x.mediaType}${x.id}`))]);
          setPage(page + 1);
        })
        .catch(() => undefined)
        .finally(() => setMore(false));
    }
  };

  if (err) return kind === 'trending' ? <Notice>{err}</Notice> : null;
  if (items && !items.length) return null;
  return (
    <Section title={title}>
      {items ? (
        <div className="row-scroll" ref={ref} onScroll={onScroll}>
          {items.map((r) => <SeerrCard key={`${r.mediaType}${r.id}`} r={r} onOpen={onOpen} />)}
          {more && <div className="card center" style={{ alignSelf: 'center' }}><div className="spinner sm" /></div>}
        </div>
      ) : (
        <SkeletonRow />
      )}
    </Section>
  );
}

function SearchTab({ client, onOpen, initial }: { client: SeerrClient; onOpen: (r: SeerrResult) => void; initial?: string }) {
  const [q, setQ] = useState(initial ?? '');
  const [res, setRes] = useState<SeerrResult[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const t = q.trim();
    if (t.length < 2) {
      setRes(null);
      return;
    }
    let alive = true;
    const h = setTimeout(() => {
      setBusy(true);
      setErr(null);
      client
        .search(t)
        .then((l) => alive && setRes(l))
        .catch((e: Error) => alive && setErr(e.message))
        .finally(() => alive && setBusy(false));
    }, 350);
    return () => {
      alive = false;
      clearTimeout(h);
    };
  }, [q, client]);

  return (
    <div>
      <div className="searchbar" style={{ margin: '12px var(--pad) 14px' }}>
        <Icon name="search" size={20} />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Film ou série à demander…")} enterKeyHint="search" />
        {busy ? <div className="spinner sm" /> : q && <button onClick={() => setQ('')} aria-label={tr("Effacer")}><Icon name="x" size={18} /></button>}
      </div>
      {err && <Notice>{err}</Notice>}
      {res && !res.length && !busy && <Empty icon="search" title={tr("Aucun résultat")} text={tr("Essaie un autre titre (ou le titre original).")} />}
      {res && res.length > 0 && (
        <div className="grid" style={{ padding: '0 var(--pad)' }}>
          {res.map((r) => <SeerrCard key={`${r.mediaType}${r.id}`} r={r} onOpen={onOpen} grid />)}
        </div>
      )}
      {!res && !err && <Empty icon="sparkles" title={tr("Cherche dans tout TMDB")} text={tr("Même ce qui n'est pas encore sur ton serveur : tu pourras le demander en un geste.")} />}
    </div>
  );
}

function RequestsTab({ client, onOpen }: { client: SeerrClient; onOpen: (type: SeerrMediaType, id: number) => void }) {
  const [mine, setMine] = useState(true);
  const [list, setList] = useState<SeerrRequest[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [n, setN] = useState(0);

  useEffect(() => {
    let alive = true;
    setList(null);
    setErr(null);
    client.requests(mine).then((l) => alive && setList(l)).catch((e: Error) => alive && setErr(e.message));
    return () => {
      alive = false;
    };
  }, [client, mine, n]);

  const cancel = async (r: SeerrRequest) => {
    if (!confirm(tr("Annuler la demande « {0} » ?", [r.title ?? 'ce titre']))) return;
    try {
      await client.cancel(r.id);
      toast(tr("Demande annulée"), 'ok');
      setN(n + 1);
    } catch (e) {
      toast((e as Error).message, 'err');
    }
  };

  return (
    <div>
      <div className="chip-row" style={{ margin: '12px 0 8px' }}>
        <button className={`chip ${mine ? 'active' : ''}`} onClick={() => setMine(true)}>{tr("Les miennes")}</button>
        <button className={`chip ${!mine ? 'active' : ''}`} onClick={() => setMine(false)}>{tr("Toutes")}</button>
        <button className="chip" onClick={() => setN(n + 1)} aria-label={tr("Actualiser")}><Icon name="refresh" size={15} /></button>
      </div>
      {err && <Notice>{err}</Notice>}
      {!list && !err && <div className="center" style={{ padding: 40 }}><div className="spinner" /></div>}
      {list && !list.length && <Empty icon="sparkles" title={tr("Aucune demande")} text={tr("Les films et séries que tu demandes apparaîtront ici, avec leur avancement.")} />}
      {list && list.length > 0 && (
        <div className="req-list">
          {list.map((r) => {
            const st = requestLabel(r);
            return (
              <div key={r.id} className="req-row">
                <button className="req-main" onClick={() => onOpen(r.mediaType, r.tmdbId)}>
                  <div className="req-poster"><Img src={r.poster} alt="" fallback={<Icon name={r.mediaType === 'tv' ? 'tv' : 'film'} size={22} />} /></div>
                  <div className="req-body">
                    <div className="req-title">{r.title ?? `TMDB ${r.tmdbId}`}</div>
                    <div className="req-sub">
                      {[r.mediaType === 'tv' ? tr("Série") : tr("Film"), r.year, r.seasons.length ? tr("Saison{0} {1}", [r.seasons.length > 1 ? 's' : '', r.seasons.join(', ')]) : null, !mine && r.requestedBy ? tr("par {0}", [r.requestedBy]) : null].filter(Boolean).join(' · ')}
                    </div>
                    <span className={`pill ${st.tone}`}>{st.text}</span>
                  </div>
                </button>
                {r.status === 1 && (
                  <button className="icon-btn" onClick={() => void cancel(r)} aria-label={tr("Annuler la demande")}><Icon name="trash" size={18} /></button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function DetailSheet({ client, target, onClose }: { client: SeerrClient; target: { type: SeerrMediaType; id: number; preview?: SeerrResult }; onClose: () => void }) {
  const [d, setD] = useState<SeerrDetails | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [n, setN] = useState(0);

  useEffect(() => {
    let alive = true;
    client
      .details(target.type, target.id)
      .then((x) => {
        if (!alive) return;
        setD(x);
        // Par défaut : toutes les saisons pas encore disponibles ni demandées
        setPicked(new Set(x.seasons.filter((s) => !s.status || s.status === MEDIA_STATUS.UNKNOWN).map((s) => s.seasonNumber)));
      })
      .catch((e: Error) => alive && setErr(e.message));
    return () => {
      alive = false;
    };
  }, [client, target.type, target.id, n]);

  const base = d ?? target.preview;
  const st = statusLabel(d?.status ?? target.preview?.status, d?.requested);
  const available = d?.status === MEDIA_STATUS.AVAILABLE;
  const canRequest = d && !available && (d.mediaType === 'tv' ? picked.size > 0 : !d.status || d.status === MEDIA_STATUS.UNKNOWN || d.status === MEDIA_STATUS.DELETED);

  const doRequest = async () => {
    if (!d) return;
    setBusy(true);
    try {
      await client.request(d.mediaType, d.id, d.mediaType === 'tv' ? [...picked].sort((a, b) => a - b) : undefined);
      haptic(20);
      toast(tr("« {0} » demandé", [d.title]), 'ok');
      setN(n + 1);
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const toggle = (s: number) => {
    const next = new Set(picked);
    if (next.has(s)) next.delete(s);
    else next.add(s);
    setPicked(next);
  };

  return (
    <Sheet onClose={onClose} label={base?.title ?? tr("Détails")} wide>
      <div className="seerr-detail">
        {base?.backdrop && <div className="seerr-bd"><Img src={base.backdrop} alt="" /></div>}
        <div className="seerr-head">
          <div className="seerr-poster"><Img src={base?.poster} alt="" fallback={<Icon name={target.type === 'tv' ? 'tv' : 'film'} size={28} />} /></div>
          <div style={{ minWidth: 0 }}>
            <h2 className="seerr-title">{base?.title ?? '…'}</h2>
            <div className="seerr-meta">
              {[target.type === 'tv' ? tr("Série") : tr("Film"), base?.year, d?.runtime ? `${d.runtime} min` : null, base?.rating ? `★ ${base.rating.toFixed(1)}` : null].filter(Boolean).join(' · ')}
            </div>
            {st.text && <span className={`pill ${st.tone}`} style={{ marginTop: 8 }}>{st.text}</span>}
          </div>
        </div>
        {err && <Notice>{err}</Notice>}
        {d?.tagline && <p className="seerr-tagline">{d.tagline}</p>}
        {base?.overview && <p className="seerr-overview">{base.overview}</p>}
        {d && d.genres.length > 0 && <div className="seerr-genres">{d.genres.join(' · ')}</div>}

        {d && (d.streaming.length > 0 || d.rentBuy.length > 0) && (
          <div className="seerr-block">
            <h3>{tr("Où regarder")}</h3>
            {d.streaming.length > 0 && <ProviderList label={tr("Abonnement")} list={d.streaming} title={d.title} />}
            {d.rentBuy.length > 0 && <ProviderList label={tr("Location / achat")} list={d.rentBuy} title={d.title} />}
            <div className="seerr-note">{tr("Touche un service pour y chercher le titre · données JustWatch via TMDB.")}</div>
          </div>
        )}

        {d && d.mediaType === 'tv' && d.seasons.length > 0 && !available && (
          <div className="seerr-block">
            <h3>{tr("Saisons")}</h3>
            <div className="seerr-seasons">
              {d.seasons.map((s) => {
                const done = s.status !== undefined && s.status !== MEDIA_STATUS.UNKNOWN && s.status !== MEDIA_STATUS.DELETED;
                const lbl = statusLabel(s.status);
                return (
                  <button key={s.seasonNumber} className={`chip ${picked.has(s.seasonNumber) ? 'active' : ''}`} disabled={done} onClick={() => toggle(s.seasonNumber)} title={lbl.text || undefined}>
                    {done && <Icon name={lbl.tone === 'ok' ? 'check' : 'clock'} size={13} />} S{s.seasonNumber}
                    <span style={{ opacity: 0.6, marginLeft: 4 }}>{s.episodeCount} {tr("ép.")}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="seerr-actions">
          {available || d?.status === MEDIA_STATUS.PARTIAL ? (
            <button className="btn btn-accent" onClick={() => { onClose(); navigate(routes.search(base?.title ?? '')); }}>
              <Icon name="play" size={18} /> {tr("Trouver dans ma bibliothèque")}
            </button>
          ) : null}
          {canRequest && (
            <button className="btn btn-accent" disabled={busy} onClick={() => void doRequest()}>
              {busy ? <div className="spinner sm" /> : <Icon name="plus" size={18} />}
              {d?.mediaType === 'tv' ? tr("Demander {0}", [picked.size === d.seasons.length ? tr("toute la série") : tr("{0} saison{1}", [picked.size, picked.size > 1 ? 's' : ''])]) : tr("Demander")}
            </button>
          )}
          {!d && !err && <div className="center" style={{ padding: 12 }}><div className="spinner" /></div>}
        </div>
      </div>
    </Sheet>
  );
}

function ProviderList({ label, list, title }: { label: string; list: { name: string; logo?: string }[]; title: string }) {
  return (
    <div className="seerr-providers">
      <span className="lbl">{label}</span>
      <div className="logos">
        {list.slice(0, 10).map((p) => (
          <button
            key={p.name}
            className="prov"
            title={p.name}
            aria-label={tr("Ouvrir dans {0}", [p.name])}
            onClick={() => {
              const url = serviceSearchUrl(p.name, title);
              if (url) openExternal(url);
              else toast(tr("Disponible sur {0}", [p.name]), 'info');
            }}
          >
            {p.logo ? <img src={p.logo} alt={p.name} loading="lazy" /> : <span>{p.name}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}
