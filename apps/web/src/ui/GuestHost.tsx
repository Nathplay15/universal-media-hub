import { setLocalFavorite, useStore } from '../lib/store';
import { busyNow, guestAsks, playForGuest } from '../lib/guest';
import { Icon } from './icons';
import { Img } from './Img';
import { Sheet } from './Sheet';
import { tr } from '../i18n';

/** Titre proposé par un invité : accepté, gardé pour plus tard ou refusé */
export function GuestHost() {
  const ask = useStore(guestAsks, (l) => l[0]);
  if (!ask) return null;
  const done = () => guestAsks.set((l) => l.slice(1));
  return (
    <Sheet key={ask.item.id} over onClose={done} label={tr("Proposition d'un invité")}>
      <div className="sync-ask guest-ask">
        <Img src={ask.item.poster ?? ask.item.thumb} fallback={null} />
        <div className="sheet-title">{tr("{0} propose « {1} »", [ask.name, ask.item.title])}</div>
        {busyNow() && <p>{tr("La lecture en cours s'arrêtera.")}</p>}
        <div className="sync-btns">
          <button className="btn btn-soft" onClick={done}>{tr("Non merci")}</button>
          <button className="btn btn-soft" onClick={() => { setLocalFavorite(ask.item, true); done(); }}><Icon name="bookmark" size={18} /> {tr("Plus tard")}</button>
          <button className="btn btn-primary" onClick={() => { done(); playForGuest(ask.item); }}><Icon name="play" size={18} /> {tr("Lancer")}</button>
        </div>
      </div>
    </Sheet>
  );
}
