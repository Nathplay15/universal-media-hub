import { useEffect, useState } from 'react';
import { verifyBiometric } from '../lib/biometric';
import { listProfiles, switchProfile, type Profile } from '../lib/profiles';
import { PinPad } from './PinPad';
import { Icon } from './icons';
import { tr } from '../i18n';

export function ProfileAvatar({ p, size = 96 }: { p: Profile; size?: number }) {
  const letter = (p.name || tr("Principal")).trim().charAt(0).toUpperCase();
  return (
    <span className="profile-avatar" style={{ width: size, height: size, fontSize: size * 0.42, background: `linear-gradient(135deg, ${p.color}, color-mix(in srgb, ${p.color} 55%, #000))` }}>
      {letter}
    </span>
  );
}

/** Écran « Qui regarde ? » au lancement quand plusieurs profils existent */
export function ProfilePicker({ onDone }: { onDone: () => void }) {
  const list = listProfiles();
  const [locked, setLocked] = useState<Profile | null>(null);
  const open = (p: Profile) => {
    if (p.pin) return setLocked(p);
    switchProfile(p.id);
    onDone();
  };
  // Profil avec empreinte : demandée tout de suite, le code reste en secours
  useEffect(() => {
    if (!locked?.bio) return;
    let off = false;
    void verifyBiometric(locked.name || tr("Principal")).then((ok) => {
      if (!ok || off) return;
      switchProfile(locked.id);
      onDone();
    });
    return () => {
      off = true;
    };
  }, [locked?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (locked)
    return (
      <div className="profile-picker">
        <button className="icon-btn profile-back" onClick={() => setLocked(null)} aria-label={tr("Retour")}><Icon name="arrow-left" size={24} /></button>
        <PinPad
          title={locked.name || tr("Principal")}
          sub={tr("Saisis le code du profil")}
          onDone={(pin) => {
            if (pin !== locked.pin) return false;
            switchProfile(locked.id);
            onDone();
          }}
        />
      </div>
    );
  return (
    <div className="profile-picker">
      <h1>{tr("Qui regarde ?")}</h1>
      <div className="profile-grid">
        {list.map((p) => (
          <button key={p.id} className="profile-tile" onClick={() => open(p)}>
            <ProfileAvatar p={p} />
            <span className="profile-name">{p.name || tr("Principal")}{p.pin && <Icon name="lock" size={13} />}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
