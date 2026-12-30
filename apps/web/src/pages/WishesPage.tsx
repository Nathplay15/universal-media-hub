import { byVotes, dropWish, findWish, nameOf, vote, wishesStore, type Wish } from '../lib/wishes';
import { currentProfileId, isKids } from '../lib/profiles';
import { navigate, routes } from '../lib/router';
import { useStore } from '../lib/store';
import { tr } from '../i18n';
import { Empty } from '../ui/Empty';
import { Icon } from '../ui/icons';
import { Img } from '../ui/Img';
import { TopBar } from '../ui/Layout';
import { toast } from '../ui/toast';

/** Envies de la famille : proposées depuis n'importe quel profil, puis votées */
export default function WishesPage() {
  const all = useStore(wishesStore);
  // Un enfant ne voit que ses propres envies : les titres des grands ne le regardent pas
  const list = byVotes(isKids ? all.filter((w) => w.by === currentProfileId) : all);
  const open = async (w: Wish) => {
    const it = await findWish(w).catch(() => undefined);
    if (it) navigate(routes.item(it.id));
    else toast(tr("Ce titre n'est pas sur les serveurs de ce profil"), 'info');
  };
  return (
    <div>
      <TopBar back title={tr("Envies de la famille")} />
      <h1 className="page-title">{tr("Envies de la famille")}</h1>
      {list.length ? (
        <>
          <p className="page-sub">{tr("La même liste pour tous les profils. Le cœur donne ta voix.")}</p>
          {list.length > 1 && !isKids && <div style={{ padding: '14px var(--pad)' }}><button className="btn btn-accent" onClick={() => navigate('/choose?from=wishes')}><Icon name="heart" size={18} /> {tr("Voter pour ce soir")}</button></div>}
          <div className="list">
            {list.map((w) => {
              const mine = w.votes.includes(currentProfileId);
              return (
                <div key={w.key} className="wish">
                  <button className="list-item" onClick={() => void open(w)}>
                    <div className="list-thumb wish-poster"><Img src={w.item.poster ?? w.item.thumb} fallback={<Icon name="film" size={20} />} /></div>
                    <div className="list-body">
                      <div className="list-title">{w.item.title}{w.item.year ? ` (${w.item.year})` : ''}</div>
                      <div className="list-sub">{tr("Proposé par {0}", [nameOf(w.by)])}</div>
                      {w.votes.length > 0 && <div className="list-sub"><Icon name="heart-fill" size={12} /> {w.votes.map(nameOf).join(', ')}</div>}
                    </div>
                  </button>
                  <button className="icon-btn" aria-pressed={mine} style={mine ? { color: '#ff5f8f' } : undefined} onClick={() => vote(w.key)} aria-label={mine ? tr("Retirer ma voix") : tr("Voter pour {0}", [w.item.title])}><Icon name={mine ? 'heart-fill' : 'heart'} size={22} /></button>
                  <button className="icon-btn" onClick={() => {
                    dropWish(w.key);
                    toast(tr("Retiré"), 'ok', { label: tr("Annuler"), run: () => wishesStore.set((l) => [...l, w]) });
                  }} aria-label={tr("Retirer {0}", [w.item.title])}><Icon name="x" size={18} /></button>
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <Empty icon="heart" title={tr("Aucune envie pour l'instant")} text={tr("Appuie longuement sur un film ou une série, puis « Proposer à la famille ». Les autres profils le verront ici et pourront voter.")} />
      )}
    </div>
  );
}
