import { useMemo } from 'react';
import { useStore } from '../lib/store';
import { heardStore, type Heard } from '../lib/heard';
import { navigate, routes } from '../lib/router';
import { shareText } from '../lib/share';
import { locale, tr } from '../i18n';
import { TopBar } from '../ui/Layout';
import { Empty } from '../ui/Empty';
import { Icon } from '../ui/icons';
import { Img } from '../ui/Img';

/** Titres entendus à la radio : à retrouver dans sa bibliothèque ou à partager */
export default function HeardPage() {
  const list = useStore(heardStore);
  const days = useMemo(() => {
    const m = new Map<string, Heard[]>();
    for (const h of list) {
      const d = new Date(h.at).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' });
      m.set(d, [...(m.get(d) ?? []), h]);
    }
    return [...m];
  }, [list]);
  const remove = (h: Heard) => heardStore.set((l) => l.filter((x) => x !== h));
  return (
    <div className="page">
      <TopBar back title={tr("Entendu à la radio")} right={list.length ? <button className="icon-btn" onClick={() => void shareText(list.map((h) => h.title).join('\n'), tr("Entendu à la radio"))} aria-label={tr("Partager")}><Icon name="share" size={20} /></button> : undefined} />
      <h1 className="page-title">{tr("Entendu à la radio")}</h1>
      {!list.length && <Empty icon="radio" title={tr("Rien pour l'instant")} text={tr("Les titres annoncés par les radios que tu écoutes s'ajoutent ici tout seuls. Certaines radios ne les annoncent pas.")} />}
      {days.map(([d, l]) => (
        <section key={d} className="section">
          <div className="section-head"><h2 className="section-title"><span>{d}</span></h2></div>
          <div className="list">
            {l.map((h) => (
              <div key={h.at + h.ref} className="list-item">
                <button style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1, minWidth: 0, textAlign: 'left' }} onClick={() => navigate(routes.search(h.title.replace(/\s+-\s+/, ' ')))} aria-label={tr("Chercher « {0} »", [h.title])}>
                  <div className="list-thumb sq"><Img src={h.poster} fallback={<Icon name="music" size={18} />} /></div>
                  <div className="list-body">
                    <div className="list-title">{h.title}</div>
                    <div className="list-sub">{new Date(h.at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })} · {h.station}</div>
                  </div>
                </button>
                <button className="icon-btn" onClick={() => remove(h)} aria-label={tr("Retirer")}><Icon name="x" size={18} /></button>
              </div>
            ))}
          </div>
        </section>
      ))}
      {list.length > 5 && <div className="center" style={{ padding: 20 }}><button className="btn btn-soft" onClick={() => window.confirm(tr("Effacer toute la liste ?")) && heardStore.set([])}><Icon name="trash" size={17} /> {tr("Tout effacer")}</button></div>}
    </div>
  );
}
