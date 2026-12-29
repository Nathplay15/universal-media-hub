import { useEffect, useState } from 'react';
import { askTime, canAskRemotely } from '../lib/family';
import { toast } from './toast';
import { grantBonus, hasParentPin, isParentPin, usedMinutes, type LockReason } from '../lib/screenTime';
import { openPicker } from '../lib/profiles';
import { settingsStore } from '../lib/store';
import { PinPad } from './PinPad';
import { Icon } from './icons';
import { tr } from '../i18n';

/** Écran du profil enfant quand le temps du jour est écoulé ou que l'heure du coucher est passée */
export function ScreenLock({ reason, onUnlock }: { reason: LockReason; onUnlock: () => void }) {
  const [pin, setPin] = useState(false);
  const [remote, setRemote] = useState(false);
  const [asked, setAsked] = useState(false);
  useEffect(() => void canAskRemotely().then(setRemote), []);
  const ask = () => {
    setAsked(true);
    askTime().catch((e: Error) => {
      setAsked(false);
      toast(e.message, 'err');
    });
  };
  if (pin) {
    return (
      <div className="screen-lock">
        <PinPad
          title={tr("Code d'un parent")}
          sub={tr("30 minutes de plus")}
          guard="parents"
          onDone={async (p) => {
            if (!(await isParentPin(p))) return false;
            grantBonus(30);
            onUnlock();
            return true;
          }}
        />
        <button className="btn btn-soft" style={{ marginTop: 18 }} onClick={() => setPin(false)}>{tr("Annuler")}</button>
      </div>
    );
  }
  return (
    <div className="screen-lock" role="dialog" aria-modal="true">
      <div className="screen-lock-ic"><Icon name={reason === 'bedtime' ? 'moon' : 'timer'} size={54} /></div>
      <h1>{reason === 'bedtime' ? tr("C'est l'heure de dormir") : tr("C'est fini pour aujourd'hui")}</h1>
      <p>
        {reason === 'bedtime'
          ? tr("On se retrouve demain matin !")
          : tr("Tu as regardé {0} minutes aujourd'hui, le maximum prévu est de {1} minutes. À demain !", [usedMinutes(), settingsStore.get().kidsDailyMinutes])}
      </p>
      <div className="screen-lock-actions">
        {hasParentPin() && <button className="btn btn-accent" onClick={() => setPin(true)}><Icon name="lock" size={18} /> {tr("Encore 30 minutes (code parent)")}</button>}
        {remote && <button className="btn btn-soft" disabled={asked} onClick={ask}><Icon name="bell" size={18} /> {asked ? tr("Demande envoyée, attends la réponse…") : tr("Demander plus de temps")}</button>}
        <button className="btn btn-soft" onClick={openPicker}><Icon name="users" size={18} /> {tr("Changer de profil")}</button>
      </div>
    </div>
  );
}
