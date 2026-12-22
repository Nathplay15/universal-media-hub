import { useEffect, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { createStore, useStore } from '../lib/store';
import { currentProfile } from '../lib/profiles';
import { createGroup, joinGroup, leaveGroup, listGroups, rejoin, syncSources, syncStore, type SyncGroup } from '../lib/syncplay';
import { cachedItem } from '../direct/engine';
import { playItem } from '../lib/actions';
import { Sheet, SheetItem } from './Sheet';
import { Icon } from './icons';
import { toast } from './toast';
import { tr } from '../i18n';

/** Feuille « Regarder à plusieurs » : ouverte depuis Explorer, le menu d'un titre ou le lecteur */
interface Ask {
  /** Titre à lancer pour le groupe */
  item?: MediaItem;
  source?: string;
  container?: HTMLElement | null;
}
const askStore = createStore<{ ask: Ask | null }>('umh_together_tmp', { ask: null }, false);
askStore.set({ ask: null });
export const showTogether = (ask: Ask = {}) => askStore.set({ ask });

const participants = (l: string[]) => l.join(', ');

export function TogetherHost({ inPlayer }: { inPlayer: boolean }) {
  const { ask } = useStore(askStore);
  const st = useStore(syncStore);
  const title = st.ref ? cachedItem(st.ref)?.title : undefined;
  return (
    <>
      {ask && <TogetherSheet ask={ask} onClose={() => askStore.set({ ask: null })} />}
      {st.group && !inPlayer && (
        <button className="together-pill" onClick={() => showTogether()}>
          <Icon name="users" size={18} />
          <span>{title ?? st.group.name} · {st.group.participants.length}</span>
        </button>
      )}
    </>
  );
}

function TogetherSheet({ ask, onClose }: { ask: Ask; onClose: () => void }) {
  const st = useStore(syncStore);
  const [sources, setSources] = useState<{ id: string; name: string }[] | null>(null);
  const [groups, setGroups] = useState<{ source: string; g: SyncGroup }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void syncSources().then((s) => setSources(ask.source ? s.filter((x) => x.id === ask.source) : s));
  }, [ask.source]);

  // Liste des groupes tenue à jour tant que la feuille est ouverte
  useEffect(() => {
    if (!sources || st.group) return;
    let alive = true;
    const load = async () => {
      const r = await Promise.all(sources.map(async (s) => ({ s, l: await listGroups(s.id).catch((e: Error) => e) })));
      if (!alive) return;
      setGroups(r.flatMap(({ s, l }) => (l instanceof Error ? [] : l.map((g) => ({ source: s.id, g })))));
      const bad = r.find(({ l }) => l instanceof Error);
      setError(bad ? (bad.l as Error).message : null);
    };
    void load();
    const t = window.setInterval(() => void load(), 4000);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [sources, st.group]);

  const run = (f: () => Promise<void>) => async () => {
    if (busy) return;
    setBusy(true);
    try {
      await f();
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };
  const create = (source: string) =>
    run(async () => {
      await createGroup(source, currentProfile().name ? tr("Groupe de {0}", [currentProfile().name]) : tr("Groupe MediaHub"));
      toast(tr("Groupe créé : les autres peuvent le rejoindre depuis Explorer ou l'app Jellyfin"), 'ok');
      onClose();
      if (ask.item) await playItem(ask.item);
    });

  return (
    <Sheet onClose={onClose} label={tr("Regarder à plusieurs")} container={ask.container}>
      <div className="sheet-title">{tr("Regarder à plusieurs")}</div>
      {st.group ? (
        <>
          <p className="sheet-note">{st.group.name} · {participants(st.group.participants)}</p>
          {!st.attached && ask.item && ask.item.id !== st.ref && <SheetItem icon={<Icon name="play" />} label={tr("Lancer « {0} » pour le groupe", [ask.item.title])} onClick={() => { onClose(); void playItem(ask.item!); }} />}
          {!st.attached && st.ref && <SheetItem icon={<Icon name="play" />} label={tr("Rejoindre la lecture")} onClick={() => { onClose(); rejoin(); }} />}
          <SheetItem icon={<Icon name="x" />} danger label={tr("Quitter le groupe")} onClick={run(async () => { await leaveGroup(); toast(tr("Groupe quitté"), 'info'); onClose(); })} />
        </>
      ) : (
        <>
          <p className="sheet-note">{tr("Lecture, pause et avance sont les mêmes pour tout le monde. Il faut un compte sur le même serveur Jellyfin ; ça marche aussi avec les autres apps Jellyfin.")}</p>
          {groups?.map(({ source, g }) => (
            <SheetItem key={g.GroupId} icon={<Icon name="users" />} label={tr("Rejoindre {0}", [g.GroupName])} right={participants(g.Participants)} onClick={run(async () => { await joinGroup(source, g.GroupId); toast(tr("Tu as rejoint {0}", [g.GroupName]), 'ok'); onClose(); })} />
          ))}
          {sources?.map((s) => <SheetItem key={s.id} icon={<Icon name="plus" />} label={sources.length > 1 ? tr("Créer un groupe sur {0}", [s.name]) : tr("Créer un groupe")} onClick={create(s.id)} />)}
          {(!groups || busy) && <div className="center" style={{ padding: 18 }}><div className="spinner sm" /></div>}
          {error && <p className="sheet-note">{error}</p>}
        </>
      )}
    </Sheet>
  );
}

/** Bouton visible seulement s'il y a un serveur Jellyfin */
export function useCanTogether(provider?: string): boolean {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    let alive = true;
    void syncSources().then((s) => alive && setOk(provider ? s.some((x) => x.id === provider) : s.length > 0)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [provider]);
  return ok;
}
