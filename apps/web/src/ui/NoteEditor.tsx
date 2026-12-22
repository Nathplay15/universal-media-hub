import { useState } from 'react';
import type { MediaItem } from '@umh/types';
import { useStore } from '../lib/store';
import { noteOf, notesStore, saveNote } from '../lib/notes';
import { Sheet } from './Sheet';
import { Icon } from './icons';
import { toast } from './toast';
import { tr } from '../i18n';

/** Avis personnel affiché sur la fiche (gardé sur l'appareil, dans la sauvegarde et la synchronisation avec la TV) */
export function PersonalNote({ it }: { it: MediaItem }) {
  const text = useStore(notesStore, (n) => noteOf(n, it));
  const [open, setOpen] = useState(false);
  return (
    <div className="my-note">
      {text ? (
        <button className="note-box" onClick={() => setOpen(true)}><Icon name="bookmark" size={16} /><span>{text}</span></button>
      ) : (
        <button className="btn btn-soft btn-sm" onClick={() => setOpen(true)}><Icon name="plus" size={16} /> {tr("Écrire mon avis")}</button>
      )}
      {open && <NoteSheet it={it} onClose={() => setOpen(false)} />}
    </div>
  );
}

export function NoteSheet({ it, onClose }: { it: MediaItem; onClose: () => void }) {
  const [v, setV] = useState(() => noteOf(notesStore.get(), it));
  return (
    <Sheet onClose={onClose} label={tr("Mon avis")}>
      <div className="sheet-title">{it.title}</div>
      <div className="form" style={{ margin: '0 20px 18px' }}>
        <div className="field">
          <label htmlFor="f-note">{tr("Mon avis")}</label>
          <textarea id="f-note" rows={5} maxLength={4000} value={v} onChange={(e) => setV(e.target.value)} placeholder={tr("Ce que tu en as pensé, avec qui tu l'as vu…")} />
        </div>
        <button className="btn btn-accent" onClick={() => { saveNote(it, v); toast(v.trim() ? tr("Avis enregistré") : tr("Avis effacé"), 'ok'); onClose(); }}><Icon name="check" size={18} /> {tr("Enregistrer")}</button>
      </div>
    </Sheet>
  );
}
