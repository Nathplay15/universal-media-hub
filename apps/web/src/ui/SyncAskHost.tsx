import { useSyncExternalStore } from 'react';
import { syncAsk } from '../lib/deviceLink';
import { Icon } from './icons';
import { Sheet } from './Sheet';
import { tr } from '../i18n';

/** TV : un téléphone veut envoyer ses profils et ses comptes. Le code doit être le même sur les deux écrans. */
export function SyncAskHost() {
  const a = useSyncExternalStore(syncAsk.subscribe, syncAsk.get);
  if (!a) return null;
  return (
    <Sheet onClose={() => a.answer(false)} label={tr("Recevoir les profils du téléphone")}>
      <div className="sync-ask">
        <div className="sheet-title">{tr("{0} veut envoyer ses profils à cette TV", [a.name])}</div>
        <div className="sync-code">{a.code}</div>
        <p>{tr("Accepte seulement si le même code est affiché sur ton téléphone. Les profils, serveurs, réglages et l'historique du téléphone seront ajoutés à cette TV.")}</p>
        <div className="sync-btns">
          {/* « Refuser » en premier : c'est lui qui reçoit le focus, un OK par réflexe n'accepte rien */}
          <button className="btn btn-soft" onClick={() => a.answer(false)}><Icon name="x" size={18} /> {tr("Refuser")}</button>
          <button className="btn btn-primary" onClick={() => a.answer(true)}><Icon name="check" size={18} /> {tr("Accepter")}</button>
        </div>
      </div>
    </Sheet>
  );
}
