import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { ACCENTS, setSetting, useSettings, type Settings } from '../lib/store';
import { navigate } from '../lib/router';
import { useBackClose } from '../lib/backClose';
import { Icon } from './icons';
import { tr } from '../i18n';

const FLAG = 'umh_setup';
/** Posé par l'écran de bienvenue : l'assistant s'ouvre après la première source, jamais pour quelqu'un qui met à jour */
export const markSetup = () => localStorage.setItem(FLAG, 'pending');
export const setupPending = () => localStorage.getItem(FLAG) === 'pending';

const LANGS: [string, string][] = [['fr', tr("Français")], ['en', tr("Anglais")], ['es', tr("Espagnol")], ['de', tr("Allemand")], ['it', tr("Italien")], ['pt', tr("Portugais")], ['ja', tr("Japonais")], ['ko', tr("Coréen")], ['zh', tr("Chinois")]];

function Choice<K extends keyof Settings>({ k, options }: { k: K; options: [Settings[K], string][] }) {
  const s = useSettings();
  return (
    <div className="setup-choices">
      {options.map(([v, l]) => <button key={String(v)} className={`chip ${s[k] === v ? 'active' : ''}`} onClick={() => setSetting(k, v)}>{s[k] === v && <Icon name="check" size={14} />} {l}</button>)}
    </div>
  );
}

export function SetupGuide({ onDone }: { onDone: () => void }) {
  const s = useSettings();
  const [step, setStep] = useState(0);
  const tv = document.documentElement.classList.contains('tv');
  const finish = () => {
    localStorage.removeItem(FLAG);
    setSetting('onboarded', true);
    onDone();
  };
  const steps = [
    {
      icon: 'palette', title: tr("À ton goût"), body: (
        <>
          <h4>{tr("Thème")}</h4>
          <Choice k="theme" options={[['dark', tr("Sombre")], ['oled', 'OLED'], ['light', tr("Clair")], ['auto', tr("Auto")]]} />
          <h4>{tr("Couleur")}</h4>
          <div className="accent-swatches">{ACCENTS.map((a) => <button key={a.value} className={`swatch ${s.accent === a.value ? 'active' : ''}`} style={{ background: a.value }} onClick={() => setSetting('accent', a.value)} aria-label={a.name} />)}</div>
        </>
      ),
    },
    {
      icon: 'cc', title: tr("Tes langues"), body: (
        <>
          <h4>{tr("Je regarde plutôt en")}</h4>
          <Choice k="audioLang" options={LANGS} />
          <h4>{tr("Sous-titres en")}</h4>
          <Choice k="subLang" options={LANGS} />
        </>
      ),
    },
    {
      icon: 'play', title: tr("Pendant la lecture"), body: (
        <>
          <h4>{tr("Génériques d'ouverture")}</h4>
          <Choice k="skipIntro" options={[['button', tr("Bouton « Passer »")], ['auto', tr("Passer automatiquement")], ['off', tr("Ne rien faire")]]} />
          <h4>{tr("Épisode suivant automatique")}</h4>
          <Choice k="autoplayNext" options={[[true, tr("Oui")], [false, tr("Non")]]} />
          {!tv && <><h4>{tr("Me prévenir des nouveaux épisodes")}</h4><Choice k="newEpisodeAlerts" options={[[true, tr("Oui")], [false, tr("Non")]]} /></>}
        </>
      ),
    },
    {
      icon: 'sparkles', title: tr("C'est prêt"), body: (
        <ul className="setup-tips">
          <li>{tv ? tr("Garde OK appuyé sur une affiche pour voir tout ce que tu peux en faire.") : tr("Garde le doigt appuyé sur une affiche pour voir tout ce que tu peux en faire.")}</li>
          <li>{tr("Le bouton de diffusion du lecteur envoie le film sur ta télé.")}</li>
          <li>{tr("Range l'accueil comme tu veux : bouton « Personnaliser l'accueil », tout en bas.")}</li>
        </ul>
      ),
    },
  ];
  const cur = steps[step];
  // Retour : étape précédente, au lieu de quitter l'app ou d'agir sur l'accueil caché derrière
  useBackClose(step > 0, () => setStep(step - 1));
  const main = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!tv) return;
    document.body.classList.add('tv-nav');
    main.current?.focus({ preventScroll: true });
    // L'accueil finit de se charger derrière et peut reprendre la main un instant
    const t = window.setTimeout(() => !document.activeElement?.closest('.setup') && main.current?.focus({ preventScroll: true }), 400);
    return () => window.clearTimeout(t);
  }, [step, tv]);
  const last = step === steps.length - 1;
  const next = () => {
    // L'autorisation est demandée au moment où l'utilisateur vient de dire oui aux alertes
    if (step === 2 && s.newEpisodeAlerts && Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('LocalNotifications')) void LocalNotifications.requestPermissions().catch(() => {});
    if (last) finish();
    else setStep(step + 1);
  };
  return (
    <div className="setup" role="dialog" aria-modal="true" aria-label={cur.title}>
      <div className="setup-box" key={step}>
        <div className="setup-ico"><Icon name={cur.icon} size={30} /></div>
        <h1>{cur.title}</h1>
        {cur.body}
      </div>
      <div className="setup-foot">
        <div className="setup-dots" aria-hidden>{steps.map((_, i) => <i key={i} className={i === step ? 'on' : ''} />)}</div>
        <div style={{ display: 'flex', gap: 10 }}>
          {step > 0 ? <button className="btn btn-soft" onClick={() => setStep(step - 1)}>{tr("Retour")}</button> : <button className="btn btn-soft" onClick={finish}>{tr("Passer")}</button>}
          {last && <button className="btn btn-soft" onClick={() => { finish(); navigate('/settings/add'); }}><Icon name="plus" size={18} /> {tr("Autre source")}</button>}
          <button ref={main} className="btn btn-accent" onClick={next}>{last ? tr("C'est parti") : tr("Suivant")}</button>
        </div>
      </div>
    </div>
  );
}
