import { useEffect, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { channelList, listLibraries } from '../direct/engine';
import { plainWords } from '../lib/guideScan';
import { visibleChannels } from '../lib/liveTv';
import { channelTo, dropKey, keyLabel, learnKey, PAGES, remoteKeysStore, setKey } from '../lib/remoteKeys';
import { favoritesStore, settingsStore, useStore } from '../lib/store';
import { tr } from '../i18n';
import { Empty } from '../ui/Empty';
import { Icon } from '../ui/icons';
import { TopBar } from '../ui/Layout';
import { Sheet, SheetItem } from '../ui/Sheet';
import { toast } from '../ui/toast';

/** Un bouton de la télécommande → une chaîne ou une page. `preset` : ce qu'il ouvrira, déjà choisi depuis une chaîne */
export default function ButtonsPage({ preset }: { preset?: { title: string; to: string } }) {
  const keys = useStore(remoteKeysStore);
  const [step, setStep] = useState<'learn' | 'target' | null>(preset ? 'learn' : null);
  const [key, setKeyed] = useState<{ code: number; key: string } | null>(null);
  useEffect(() => {
    if (step !== 'learn') return;
    return learnKey((k) => {
      if (preset) {
        setKey({ ...k, ...preset });
        toast(tr("Appui long sur « {0} » : {1}", [keyLabel(k.key), preset.title]), 'ok', undefined, 5000);
        setStep(null);
        return;
      }
      setKeyed(k);
      setStep('target');
    });
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps
  const choose = (title: string, to: string) => {
    if (key) setKey({ ...key, title, to });
    setStep(null);
  };
  return (
    <div>
      <TopBar back title={tr("Boutons de la télécommande")} />
      <h1 className="page-title">{tr("Boutons de la télécommande")}</h1>
      <p className="page-sub">{tr("Un appui long sur un bouton ouvre la chaîne ou la page de ton choix, depuis n'importe où dans l'app. L'appui court garde son rôle.")}</p>
      <div style={{ padding: '16px var(--pad)' }}><button className="btn btn-accent" onClick={() => setStep('learn')}><Icon name="plus" size={18} /> {tr("Programmer un bouton")}</button></div>
      {keys.length ? (
        <div className="list">
          {keys.map((k) => (
            <button key={k.code} className="list-item" onClick={() => { dropKey(k.code); toast(tr("Bouton remis comme avant"), 'ok', { label: tr("Annuler"), run: () => setKey(k) }); }}>
              <div className="list-thumb"><Icon name="remote" size={22} /></div>
              <div className="list-body"><div className="list-title">{keyLabel(k.key)}</div><div className="list-sub">{k.title}</div></div>
              <div className="list-right"><Icon name="x" size={18} /></div>
            </button>
          ))}
        </div>
      ) : (
        <Empty icon="remote" title={tr("Aucun bouton programmé")} text={tr("Les boutons de couleur, les chiffres, Menu ou Lecture conviennent bien.")} />
      )}
      {step === 'learn' && (
        <Sheet onClose={() => setStep(null)} label={tr("Appuie sur un bouton")}>
          <div className="sheet-title">{tr("Appuie sur un bouton")}</div>
          <p className="muted" style={{ margin: '0 20px 16px' }}>{tr("Appuie sur le bouton de la télécommande à programmer. Les flèches, OK, Retour, le volume et Accueil gardent leur rôle ; les boutons de marque (Netflix…) ne passent pas par l'app.")}</p>
          <SheetItem icon={<Icon name="x" />} label={tr("Annuler")} onClick={() => setStep(null)} />
        </Sheet>
      )}
      {step === 'target' && key && <TargetSheet label={keyLabel(key.key)} onPick={choose} onClose={() => setStep(null)} />}
    </div>
  );
}

function TargetSheet({ label, onPick, onClose }: { label: string; onPick: (title: string, to: string) => void; onClose: () => void }) {
  const [all, setAll] = useState<MediaItem[] | null>(null);
  const [q, setQ] = useState('');
  useEffect(() => {
    let off = false;
    void (async () => {
      const srcs = [...new Set((await listLibraries()).filter((l) => l.type === 'channel').map((l) => l.provider))];
      const lists = await Promise.all(srcs.map((s) => channelList(`${s}:0`).catch(() => [] as MediaItem[])));
      const favs = favoritesStore.get();
      const l = visibleChannels(lists.flat(), settingsStore.get().groupChannels);
      if (!off) setAll([...l.filter((c) => favs[c.id]), ...l.filter((c) => !favs[c.id])]);
    })().catch(() => !off && setAll([]));
    return () => {
      off = true;
    };
  }, []);
  const found = (all ?? []).filter((c) => !q.trim() || plainWords(c.title).includes(plainWords(q).trim())).slice(0, 40);
  return (
    <Sheet onClose={onClose} label={tr("Appui long sur « {0} »", [label])}>
      <div className="sheet-title">{tr("Appui long sur « {0} »", [label])}</div>
      {PAGES().map((p) => <SheetItem key={p.to} icon={<Icon name="grid" />} label={p.title} onClick={() => onPick(p.title, p.to)} />)}
      {!!all?.length && (
        <>
          <div className="form" style={{ paddingTop: 8 }}><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Chercher une chaîne")} aria-label={tr("Chercher une chaîne")} /></div>
          {found.map((c) => <SheetItem key={c.id} icon={<Icon name="live" />} label={c.title} onClick={() => onPick(c.title, channelTo(c.id))} />)}
        </>
      )}
    </Sheet>
  );
}
