import { useEffect, useState } from 'react';
import { verifyBiometric } from '../lib/biometric';
import { pinMatches } from '../lib/pin';
import { listProfiles, switchProfile, type Profile } from '../lib/profiles';
import { PinPad } from './PinPad';
import { Icon } from './icons';
import { tr } from '../i18n';

export function ProfileAvatar({ p, size = 96 }: { p: Profile; size?: number }) {
  const letter = (p.name || tr("Principal")).trim().charAt(0).toUpperCase();
  return (
    <span className="profile-avatar" style={{ width: size, height: size, fontSize: size * 0.42, background: `linear-gradient(135deg, ${p.color}, color-mix(in srgb, ${p.color} 55%, #000))` }}>
      {p.photo ? <img src={p.photo} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 'inherit' }} /> : letter}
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
          guard={locked.id}
          onDone={async (pin) => {
            if (!(await pinMatches(pin, locked.pin))) return false;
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

/** Photo choisie → carré JPEG de 192 px (léger, gardé avec les profils) */
export async function squarePhoto(file: File, size = 192): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, ko) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => ko(new Error(tr("Image illisible")));
      i.src = url;
    });
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    c.getContext('2d')!.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
    return c.toDataURL('image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}
