import { useRef, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { addDeviceFiles, forgetDeviceFile, listDeviceFiles, nativePickerAvailable, pickDeviceFiles } from '../direct/providers/files';
import { shelfStore, withShelf } from '../lib/bookShelf';
import { isBook } from '../direct/util';
import { exportPassages } from '../lib/exportPassages';
import { highlightsStore } from '../lib/highlights';
import { ReadingGoal } from '../ui/ReadingGoal';
import { Sheet, SheetItem } from '../ui/Sheet';
import { useStore } from '../lib/store';
import { navigate, routes } from '../lib/router';
import { tr } from '../i18n';
import { TopBar } from '../ui/Layout';
import { Empty } from '../ui/Empty';
import { Icon } from '../ui/icons';
import { Img } from '../ui/Img';
import { toast } from '../ui/toast';

/** Livres et BD présents sur le téléphone, et ceux commencés ailleurs (réseau, catalogues) */
export default function BooksPage() {
  const input = useRef<HTMLInputElement>(null);
  const shelf = useStore(shelfStore);
  const [edit, setEdit] = useState(false);
  const [exp, setExp] = useState(false);
  const marks = useStore(highlightsStore, (l) => Object.values(l).filter((h) => !h.gone).length);
  const [, again] = useState(0);
  const phone = listDeviceFiles().filter((i) => i.type === 'comic');
  const going = Object.values(shelf).filter((e) => e.item.provider !== 'device' && e.page > 0 && e.page < e.count - 1).sort((a, b) => b.at - a.at).map((e) => withShelf(e.item));
  // Lus récemment d'abord, puis les derniers ajoutés
  phone.sort((a, b) => (shelf[b.id]?.at ?? 0) - (shelf[a.id]?.at ?? 0) || (b.dateAdded ?? '').localeCompare(a.dateAdded ?? ''));

  const added = (l: MediaItem[]) => {
    again((n) => n + 1);
    if (l.length === 1) navigate(routes.read(l[0].id));
    else if (l.length) toast(tr("{0} livres ajoutés", [l.length]), 'ok');
  };
  const add = () => {
    if (nativePickerAvailable()) void pickDeviceFiles(true).then(added).catch(() => input.current?.click());
    else input.current?.click();
  };
  const grid = (l: MediaItem[], removable: boolean) => (
    <div className="book-grid">
      {l.map((b) => (
        <button key={b.id} className="book-tile" onClick={() => {
          if (edit && removable) {
            forgetDeviceFile(b.id.slice('device:'.length));
            again((n) => n + 1);
          } else navigate(routes.read(b.id));
        }}>
          <span className="cover">
            <Img src={b.poster} fallback={<Icon name="book-open" size={34} />} />
            {b.watched && <span className="ok"><Icon name="check" size={14} /></span>}
            {edit && removable && <span className="del"><Icon name="x" size={18} /></span>}
            {b.progress !== undefined && <span className="bar"><i style={{ width: `${b.progress * 100}%` }} /></span>}
          </span>
          <span className="n">{b.title}</span>
        </button>
      ))}
    </div>
  );
  return (
    <>
      <TopBar title={tr("Mes livres")} back />
      <div className="page">
        <div className="chip-row" style={{ marginBottom: 16 }}>
          <button className="btn btn-accent" onClick={add}><Icon name="plus" size={18} /> {tr("Ajouter des livres")}</button>
          {phone.length > 0 && <button className="btn btn-soft" aria-pressed={edit} onClick={() => setEdit(!edit)}>{edit ? tr("Terminé") : tr("Retirer")}</button>}
        </div>
        <ReadingGoal />
        {marks > 0 && (
          <button className="read-goal" onClick={() => setExp(true)}>
            <span className="ring"><Icon name="bookmark" size={20} /></span>
            <span className="b"><b>{tr("Passages surlignés")} · {marks}</b><small>{tr("Les exporter vers Obsidian, Notion ou Readwise")}</small></span>
            <Icon name="chevron-right" size={18} />
          </button>
        )}
        {exp && (
          <Sheet onClose={() => setExp(false)} label={tr("Passages surlignés")}>
            <div className="sheet-title">{tr("Passages surlignés")}</div>
            <SheetItem icon={<Icon name="download" />} label={tr("Exporter dans un fichier (Markdown)")} onClick={() => { setExp(false); exportPassages('md'); }} />
            <SheetItem icon={<Icon name="download" />} label={tr("Exporter pour Readwise (CSV)")} onClick={() => { setExp(false); exportPassages('csv'); }} />
          </Sheet>
        )}
        {phone.length ? grid(phone, true) : <Empty icon="book-open" title={tr("Aucun livre pour l'instant")}>{tr("Choisis des fichiers EPUB, PDF, CBZ, CBR ou CB7 de ton téléphone : ils restent à leur place et s'ouvrent ici.")}</Empty>}
        {going.length > 0 && <><h2 className="section-title" style={{ margin: '26px var(--pad) 12px' }}>{tr("Commencés ailleurs")}</h2>{grid(going, false)}</>}
      </div>
      <input ref={input} type="file" multiple hidden accept=".epub,.pdf,.cbz,.cbr,.cb7,application/epub+zip,application/pdf" onChange={(e) => {
        const f = [...(e.target.files ?? [])].filter((x) => isBook(x.name));
        e.target.value = '';
        added(addDeviceFiles(f));
      }} />
    </>
  );
}
