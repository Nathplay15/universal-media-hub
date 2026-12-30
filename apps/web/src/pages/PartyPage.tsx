import { useState } from 'react';
import { useImageSrc } from '../lib/nativeImage';
import { host, holdParty, joinParty, leaveParty, partyAvailable, partyDelay, partyStore, stopHost } from '../lib/party';
import { navigate } from '../lib/router';
import { myName } from '../lib/near';
import { setSetting, useSettings, useStore } from '../lib/store';
import { audioStore } from '../player/audioStore';
import { tr } from '../i18n';
import { Empty } from '../ui/Empty';
import { Icon } from '../ui/icons';
import { TopBar } from '../ui/Layout';
import { NearDoor, NearList } from '../ui/Near';
import { toast } from '../ui/toast';

/** La même musique sur plusieurs appareils de la maison, en même temps */
export default function PartyPage() {
  const s = useSettings();
  const g = useStore(partyStore);
  const open = useStore(host.store, (d) => !!d);
  const delay = useStore(partyDelay);
  const cur = useStore(audioStore, (a) => a.queue[a.index]);
  const art = useImageSrc(g?.now?.art);
  const [join, setJoin] = useState(false);
  const fail = (e: Error) => toast(e.message, 'err');

  if (!partyAvailable())
    return (
      <div className="page">
        <TopBar back title={tr("Écouter à plusieurs")} />
        <Empty icon="headphones" title={tr("Écouter à plusieurs")} text={tr("Disponible dans l'application Android, avec le lecteur Android activé.")} />
      </div>
    );
  return (
    <div className="page">
      <TopBar back title={tr("Écouter à plusieurs")} />
      <h1 className="page-title">{tr("Écouter à plusieurs")}</h1>
      <p className="page-sub">{tr("La même musique, au même moment, sur les téléphones et la télé de la maison. Tous sur le même Wi-Fi, avec l'app ouverte.")}</p>
      <div className="party">
        {g ? (
          <>
            {g.step === 'ask' ? (
              <div className="found-row muted"><div className="spinner sm" /><span style={{ flex: 1 }}>{tr("Accepte la demande sur {0}…", [g.name])}</span></div>
            ) : (
              <>
                <div className="party-now">
                  {art ? <img src={art} alt="" /> : <div className="ph"><Icon name="disc" size={44} /></div>}
                  <b>{g.radio ? tr("Une radio ne peut pas être partagée") : g.now?.title ?? tr("Rien en lecture")}</b>
                  <span>{g.now?.artist}</span>
                  <small>{tr("Avec {0}", [g.name])}{g.drift !== null && g.playing && !g.held ? ` · ${Math.abs(g.drift) < 40 ? tr("bien calé") : tr("se cale… ({0} ms)", [g.drift])}` : ''}</small>
                </div>
                <label className="field" htmlFor="party-delay">
                  <span>{tr("Décalage de cet appareil : {0} ms", [delay])}</span>
                  <input id="party-delay" type="range" min={-600} max={600} step={10} value={delay} onChange={(e) => partyDelay.set(+e.target.value)} />
                  <small className="muted">{tr("Enceinte ou casque Bluetooth en retard : va vers la gauche.")}</small>
                </label>
                <button className="btn btn-accent" onClick={() => holdParty(!g.held)}><Icon name={g.held ? 'play' : 'pause'} size={18} /> {g.held ? tr("Reprendre ici") : tr("Pause ici seulement")}</button>
              </>
            )}
            <button className="btn btn-soft" onClick={() => void leaveParty()}><Icon name="x" size={18} /> {tr("Quitter")}</button>
          </>
        ) : open ? (
          <>
            <NearDoor door={host} wait={tr("Sur l'autre appareil : Explorer, Écouter à plusieurs, Rejoindre.")} />
            {!cur && <p className="muted">{tr("Lance une musique : tous la suivront.")}</p>}
            <button className="btn btn-soft" onClick={() => void stopHost()}><Icon name="x" size={18} /> {tr("Arrêter")}</button>
          </>
        ) : join ? (
          <>
            <NearList kind="music" empty={tr("Recherche sur le Wi-Fi… L'autre appareil doit avoir touché « Mener la musique ».")} onPick={(n) => { setJoin(false); void joinParty(n).catch(fail); }} />
            <button className="btn btn-soft" onClick={() => setJoin(false)}>{tr("Annuler")}</button>
          </>
        ) : (
          <>
            <button className="btn btn-accent" onClick={() => void host.open().catch(fail)}><Icon name="disc" size={18} /> {tr("Mener la musique")}</button>
            <button className="btn btn-soft" onClick={() => navigate('/jukebox')}><Icon name="users" size={18} /> {tr("File de soirée")}</button>
            <button className="btn btn-soft" onClick={() => setJoin(true)}><Icon name="headphones" size={18} /> {tr("Rejoindre")}</button>
            <div className="field"><label htmlFor="near-name">{tr("Nom de cet appareil")}</label><input id="near-name" value={s.nearName} placeholder={myName()} maxLength={40} onChange={(e) => setSetting('nearName', e.target.value)} /></div>
          </>
        )}
      </div>
    </div>
  );
}
