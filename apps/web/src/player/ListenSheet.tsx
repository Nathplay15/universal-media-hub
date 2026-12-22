import { useEffect, useState } from 'react';
import { Ear } from '../plugins';
import { Icon } from '../ui/icons';
import { Sheet, SheetItem } from '../ui/Sheet';
import { locale, tr } from '../i18n';
import { readableError } from '../direct/http';
import { voices, type Voice } from './listen';

export function langName(code: string): string {
  try {
    const n = new Intl.DisplayNames([locale], { type: 'language' }).of(code) ?? code;
    return n.charAt(0).toUpperCase() + n.slice(1);
  } catch {
    return code;
  }
}

/** Langue parlée dans la vidéo : son modèle se télécharge une seule fois */
export function ListenSheet({ spoken, onClose, onPick, container }: { spoken: string; onClose: () => void; onPick: (v: Voice) => void; container?: HTMLElement | null }) {
  const [list, setList] = useState<Voice[] | null>(null);
  const [have, setHave] = useState<string[]>([]);
  const [busy, setBusy] = useState<{ id: string; percent: number } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let sub: { remove: () => Promise<void> } | null = null;
    let off = false;
    void Ear.addListener('voice', (e) => setBusy((b) => b && { ...b, percent: e.percent })).then((h) => (off ? void h.remove() : (sub = h)));
    void (async () => {
      const got = (await Ear.voices().catch(() => ({ list: [] as string[] }))).list;
      if (off) return;
      setHave(got);
      const all = await voices().catch((e: Error) => {
        // Hors ligne : les langues déjà là suffisent
        if (!got.length && !off) setError(readableError(e.message));
        return got.map((id) => ({ id, lang: id, url: '', size: '' }));
      });
      if (off) return;
      const rank = (v: Voice) => (v.lang === spoken ? 0 : got.includes(v.id) ? 1 : 2);
      setList(all.sort((a, b) => rank(a) - rank(b) || langName(a.lang).localeCompare(langName(b.lang))));
    })();
    return () => {
      off = true;
      void sub?.remove();
    };
  }, [spoken]);
  const pick = async (v: Voice) => {
    if (busy) return;
    if (have.includes(v.id)) return onPick(v);
    setBusy({ id: v.id, percent: 0 });
    setError('');
    try {
      await Ear.fetchVoice({ lang: v.id, url: v.url });
      setHave((h) => [...h, v.id]);
      onPick(v);
    } catch (e) {
      setError(readableError((e as Error).message));
    }
    setBusy(null);
  };
  return (
    <Sheet container={container} onClose={onClose} label={tr("Créer des sous-titres à l'écoute")}>
      <div className="sheet-title">{tr("Quelle langue est parlée ?")}</div>
      <p className="page-sub" style={{ padding: '0 22px 8px', margin: 0, fontSize: '.85rem' }}>{tr("Tout se passe sur l'appareil. La langue se télécharge une seule fois. Le résultat n'est pas parfait, surtout avec de la musique ou des cris.")}</p>
      {error && <div className="form-msg err" style={{ margin: '6px 18px 12px' }}>{error}</div>}
      {!list && !error && <div className="found-row muted" style={{ margin: '6px 18px' }}><div className="spinner sm" /> {tr("Recherche…")}</div>}
      {list?.map((v) => (
        <SheetItem key={v.id} icon={<Icon name={have.includes(v.id) ? 'mic' : 'download'} />} active={v.lang === spoken} label={langName(v.lang)} right={busy?.id === v.id ? `${busy.percent} %` : have.includes(v.id) ? tr("Prête") : v.size} onClick={() => void pick(v)} />
      ))}
    </Sheet>
  );
}
