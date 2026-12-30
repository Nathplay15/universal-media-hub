import { useEffect, useRef, useState } from 'react';
import { nativePickerAvailable } from '../direct/providers/files';
import { MediaPicker } from '../plugins';
import { CONSOLES, consoleName } from '../lib/consoles';
import { findArts } from '../lib/gameArt';
import { gamesStore } from '../lib/emulator';
import { addBios, addGame, forgetGame, gameTitle, guessConsole, phoneBiosStore, phoneGamesStore, type Picked } from '../lib/phoneGames';
import { navigate, routes } from '../lib/router';
import { setSetting, useSettings, useStore } from '../lib/store';
import { tr } from '../i18n';
import { TopBar } from '../ui/Layout';
import { Empty } from '../ui/Empty';
import { Icon } from '../ui/icons';
import { Img } from '../ui/Img';
import { Sheet, SheetItem } from '../ui/Sheet';
import { toast } from '../ui/toast';

/** Jeux rétro du téléphone, sans serveur */
export default function GamesPage() {
  const games = useStore(phoneGamesStore);
  const bios = useStore(phoneBiosStore);
  const played = useStore(gamesStore);
  const input = useRef<HTMLInputElement>(null);
  const kind = useRef<'game' | 'bios'>('game');
  const [edit, setEdit] = useState(false);
  /** Fichiers dont la console n'est pas sûre : la question est posée un par un */
  const [ask, setAsk] = useState<Picked[]>([]);
  const s = useSettings();
  useEffect(() => void findArts(), [games.length, s.gameArt]);
  const at = (id: string) => played[`device:game-${id}`]?.at ?? 0;
  const list = [...games].sort((a, b) => at(b.id) - at(a.id) || b.added - a.added);

  const take = async (files: Picked[]) => {
    try {
      if (kind.current === 'bios') {
        for (const f of files) await addBios(f);
        if (files.length) toast(tr("BIOS ajouté : il sera donné aux consoles qui le demandent"), 'ok');
        return;
      }
      const unsure: Picked[] = [];
      let n = 0;
      for (const f of files) {
        const slug = await guessConsole(f);
        if (slug) {
          await addGame(f, slug);
          n++;
        } else unsure.push(f);
      }
      if (n) toast(tr("{0} jeu(x) ajouté(s)", [n]), 'ok');
      setAsk(unsure);
    } catch (e) {
      toast((e as Error).message, 'err');
    }
  };
  const pick = (k: 'game' | 'bios') => {
    kind.current = k;
    if (nativePickerAvailable()) void MediaPicker.pick({ games: true }).then(({ files }) => take(files.map((f) => ({ name: f.name, size: f.size, uri: f.uri })))).catch(() => input.current?.click());
    else input.current?.click();
  };
  const remove = (g: (typeof games)[number], text: string) => {
    if (window.confirm(text)) forgetGame(g);
  };
  return (
    <>
      <TopBar title={tr("Mes jeux")} back />
      <div className="page">
        <div className="chip-row" style={{ marginBottom: 16 }}>
          <button className="btn btn-accent" onClick={() => pick('game')}><Icon name="plus" size={18} /> {tr("Ajouter des jeux")}</button>
          <button className="btn btn-soft" onClick={() => pick('bios')}><Icon name="plus" size={18} /> {tr("Ajouter un BIOS")}</button>
          {(games.length > 0 || bios.length > 0) && <button className="btn btn-soft" aria-pressed={edit} onClick={() => setEdit(!edit)}>{edit ? tr("Terminé") : tr("Retirer")}</button>}
          {games.length > 0 && <button className="btn btn-soft" aria-pressed={s.gameArt} onClick={() => setSetting('gameArt', !s.gameArt)}><Icon name={s.gameArt ? 'check' : 'x'} size={18} /> {tr("Jaquettes automatiques")}</button>}
        </div>
        {list.length ? (
          <div className="list">
            {list.map((g) => (
              <button key={g.id} className="list-item" onClick={() => (edit ? remove(g, tr("Retirer {0} de la liste ? Le fichier et les parties restent sur l'appareil.", [gameTitle(g.name)])) : navigate(routes.game(`device:game-${g.id}`)))}>
                <div className="list-thumb game-art"><Img src={s.gameArt ? g.art : undefined} fallback={<Icon name="gamepad" size={24} />} /></div>
                <div className="list-body"><div className="list-title">{gameTitle(g.name)}</div><div className="list-sub">{consoleName(g.slug)}</div></div>
                <div className="list-right"><Icon name={edit ? 'x' : 'play'} size={18} /></div>
              </button>
            ))}
          </div>
        ) : (
          <Empty icon="gamepad" title={tr("Aucun jeu pour l'instant")}>{tr("Choisis des fichiers de jeux rétro de ton téléphone, zippés ou non. La console est reconnue toute seule quand c'est possible.")}</Empty>
        )}
        {edit && bios.length > 0 && (
          <>
            <h2 className="section-title" style={{ margin: '26px var(--pad) 12px' }}>BIOS</h2>
            <div className="list">{bios.map((g) => <button key={g.id} className="list-item" onClick={() => remove(g, tr("Retirer {0} ?", [g.name]))}><div className="list-body"><div className="list-title">{g.name}</div></div><div className="list-right"><Icon name="x" size={18} /></div></button>)}</div>
          </>
        )}
      </div>
      <input ref={input} type="file" multiple hidden onChange={(e) => {
        const f = [...(e.target.files ?? [])].map((x) => ({ name: x.name, size: x.size, file: x }));
        e.target.value = '';
        void take(f);
      }} />
      {ask[0] && (
        <Sheet key={ask[0].name} onClose={() => setAsk((l) => l.slice(1))} label={tr("Console du jeu")}>
          <div className="sheet-title">{tr("Quelle console pour {0} ?", [gameTitle(ask[0].name)])}</div>
          {CONSOLES.map(([slug, name]) => (
            <SheetItem key={slug} icon={<Icon name="gamepad" />} label={name} onClick={() => {
              const f = ask[0];
              setAsk((l) => l.slice(1));
              void addGame(f, slug).then(() => toast(tr("{0} jeu(x) ajouté(s)", [1]), 'ok')).catch((e: Error) => toast(e.message, 'err'));
            }} />
          ))}
        </Sheet>
      )}
    </>
  );
}
