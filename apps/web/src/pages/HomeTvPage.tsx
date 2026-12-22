import { useEffect, useRef, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { search } from '../direct/engine';
import { canAir, editChannel, gridOf, homeTvStore, newChannel, onAir, playSlot, removeChannel, sourceOf, type HomeChannel, type Slot } from '../lib/homeTv';
import { back, navigate } from '../lib/router';
import { useStore } from '../lib/store';
import { typeLabel } from '../lib/format';
import { tr, locale } from '../i18n';
import { TopBar } from '../ui/Layout';
import { Empty } from '../ui/Empty';
import { Icon } from '../ui/icons';
import { Img } from '../ui/Img';
import { toast } from '../ui/toast';

const clock = (t: number) => new Date(t).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });

function Channel({ ch, now }: { ch: HomeChannel; now: number }) {
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let alive = true;
    setErr('');
    gridOf(ch).then((s) => alive && setSlots(s), (e: Error) => alive && setErr(e.message));
    return () => {
      alive = false;
    };
  }, [ch]);
  const list = slots ? onAir(slots, ch.anchor, now, 4) : [];
  const cur = list[0];
  const play = () => {
    // L'heure exacte du toucher, pas celle du dernier affichage
    const live = slots && onAir(slots, ch.anchor, Date.now())[0];
    if (live) navigate(playSlot(ch.id, live.index, live.slot, live.offset));
  };
  return (
    <div className="home-ch">
      <button className="hc-main" onClick={play} disabled={!cur}>
        <Img src={cur && ch.sources[cur.slot.src]?.poster} fallback={<Icon name="tv" size={26} />} />
        <div className="b">
          <div className="k">{ch.name}</div>
          <div className="t">{cur ? cur.slot.title : err || (slots ? tr("Ajoute des séries ou des films") : tr("Préparation de la grille…"))}</div>
          {cur?.slot.sub && <div className="s">{cur.slot.sub}</div>}
          {cur && (
            <>
              <div className="card-progress" style={{ position: 'static', margin: '8px 0 5px' }}><div style={{ width: `${(cur.offset / cur.slot.duration) * 100}%` }} /></div>
              <div className="s">{clock(cur.start)} – {clock(cur.start + cur.slot.duration * 1000)}</div>
            </>
          )}
        </div>
      </button>
      <button className="icon-btn" onClick={() => navigate(`/home-tv?id=${ch.id}`)} aria-label={tr("Modifier {0}", [ch.name])}><Icon name="settings" size={19} /></button>
      {list.length > 1 && (
        <div className="hc-next">
          {list.slice(1).map((x) => <button key={x.start} onClick={() => navigate(playSlot(ch.id, x.index, x.slot, 0))}><b>{clock(x.start)}</b> {x.slot.title}</button>)}
        </div>
      )}
    </div>
  );
}

function Edit({ ch }: { ch: HomeChannel }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState<MediaItem[] | null>(null);
  const seq = useRef(0);
  useEffect(() => {
    const mine = ++seq.current;
    if (q.trim().length < 2) return setFound(null);
    const t = window.setTimeout(() => {
      search(q.trim(), 30, (l) => mine === seq.current && setFound(l.filter(canAir)))
        .then((l) => mine === seq.current && setFound(l.filter(canAir)))
        .catch((e: Error) => toast(e.message, 'err'));
    }, 350);
    return () => window.clearTimeout(t);
  }, [q]);
  const has = (id: string) => ch.sources.some((s) => s.ref === id);
  const toggle = (it: MediaItem) => editChannel(ch.id, { sources: has(it.id) ? ch.sources.filter((s) => s.ref !== it.id) : [...ch.sources, sourceOf(it)] });
  return (
    <div className="page">
      <TopBar back title={ch.name} />
      <div className="form" style={{ padding: '0 var(--pad)' }}>
        <div className="field">
          <label htmlFor="htv-name">{tr("Nom de la chaîne")}</label>
          <input id="htv-name" value={ch.name} maxLength={40} onChange={(e) => editChannel(ch.id, { name: e.target.value })} />
        </div>
      </div>
      <div className="segmented" style={{ margin: '14px var(--pad)' }}>
        <button className={ch.order === 'mix' ? 'active' : ''} onClick={() => editChannel(ch.id, { order: 'mix' })}><Icon name="shuffle" size={16} /> {tr("Mélangé")}</button>
        <button className={ch.order === 'order' ? 'active' : ''} onClick={() => editChannel(ch.id, { order: 'order' })}><Icon name="list" size={16} /> {tr("Dans l'ordre")}</button>
      </div>
      {ch.sources.length > 0 && (
        <div className="chip-row" style={{ marginBottom: 12, flexWrap: 'wrap' }}>
          {ch.sources.map((s) => (
            <button key={s.ref} className="chip active" onClick={() => editChannel(ch.id, { sources: ch.sources.filter((x) => x.ref !== s.ref) })} aria-label={tr("Retirer {0}", [s.title])}>{s.title} <Icon name="x" size={14} /></button>
          ))}
        </div>
      )}
      <div className="searchbar">
        <Icon name="search" size={18} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Série, film ou collection à ajouter…")} />
      </div>
      <div className="list" style={{ marginTop: 10 }}>
        {found?.map((it) => (
          <button key={it.id} className="list-item" onClick={() => toggle(it)} aria-pressed={has(it.id)}>
            <div className="list-thumb"><Img src={it.poster ?? it.thumb} fallback={<Icon name="tv" size={18} />} /></div>
            <div className="list-body"><div className="list-title">{it.title}</div><div className="list-sub">{[typeLabel(it.type), it.year].filter(Boolean).join(' · ')}</div></div>
            <Icon name={has(it.id) ? 'check' : 'plus'} size={20} />
          </button>
        ))}
      </div>
      {found && !found.length && <p className="page-sub">{tr("Aucun résultat")}</p>}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', padding: '22px var(--pad)' }}>
        <button className="btn btn-accent" onClick={() => back()}><Icon name="check" size={18} /> {tr("Terminé")}</button>
        <button className="btn btn-soft" onClick={() => { removeChannel(ch.id); back(); toast(tr("Chaîne supprimée"), 'info'); }}><Icon name="trash" size={18} /> {tr("Supprimer")}</button>
      </div>
    </div>
  );
}

/** Mes chaînes : ses propres séries et films qui passent comme à la télé */
export default function HomeTvPage({ id, add }: { id?: string; add?: MediaItem }) {
  const list = useStore(homeTvStore);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 10_000);
    return () => window.clearInterval(t);
  }, []);
  const ch = id && list.find((c) => c.id === id);
  if (ch) return <Edit ch={ch} />;
  const create = () => navigate(`/home-tv?id=${newChannel(tr("Ma chaîne {0}", [list.length + 1]), add ? [sourceOf(add)] : []).id}`, !!add);
  const put = (c: HomeChannel) => {
    if (add && !c.sources.some((s) => s.ref === add.id)) editChannel(c.id, { sources: [...c.sources, sourceOf(add)] });
    toast(tr("Ajouté à « {0} »", [c.name]), 'ok');
    back();
  };
  return (
    <div className="page">
      <TopBar back title={tr("Mes chaînes")} />
      <h1 className="page-title">{add ? tr("Ajouter à une chaîne") : tr("Mes chaînes")}</h1>
      <p className="page-sub">{add ? add.title : tr("Tes séries et tes films passent comme à la télé : allume, c'est déjà commencé. Rien n'est marqué comme vu.")}</p>
      {!list.length && !add && <Empty icon="tv" title={tr("Aucune chaîne")} text={tr("Mets quelques séries dans une chaîne, et laisse-la choisir pour toi.")} />}
      <div className="home-chs">
        {add
          ? list.map((c) => <button key={c.id} className="list-item" onClick={() => put(c)}><Icon name="tv" size={22} /><div className="list-body"><div className="list-title">{c.name}</div><div className="list-sub">{c.sources.map((s) => s.title).join(', ')}</div></div><Icon name="plus" size={20} /></button>)
          : list.map((c) => <Channel key={c.id} ch={c} now={now} />)}
      </div>
      <div style={{ padding: '14px var(--pad)' }}><button className="btn btn-accent" onClick={create}><Icon name="plus" size={18} /> {tr("Nouvelle chaîne")}</button></div>
    </div>
  );
}
