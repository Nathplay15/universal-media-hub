import { useEffect, useRef, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { checkChannels, type ChannelState } from '../lib/channelCheck';
import { hideChannels } from '../lib/liveTv';
import { remindMatches, teamsStore, type Match } from '../lib/teams';
import { findWord, forgetWord, MAX_HITS, planWords, wordsStore, type Hit, type WordRule } from '../lib/keywords';
import { useStore } from '../lib/store';
import { navigate, routes } from '../lib/router';
import { Sheet, SheetItem } from './Sheet';
import { Icon } from './icons';
import { toast } from './toast';
import { locale, tr } from '../i18n';

/** Vérification des chaînes affichées : celles qui ne répondent plus peuvent être masquées d'un coup */
export function CheckSheet({ channels, onClose }: { channels: MediaItem[]; onClose: () => void }) {
  const [done, setDone] = useState(0);
  const [bad, setBad] = useState<{ it: MediaItem; s: ChannelState }[]>([]);
  const [run, setRun] = useState(false);
  const alive = useRef(false);
  useEffect(() => () => {
    alive.current = false;
  }, []);
  const start = () => {
    alive.current = true;
    setRun(true);
    setDone(0);
    setBad([]);
    void checkChannels(channels, () => alive.current, (it, s) => {
      setDone((n) => n + 1);
      if (s !== 'ok') setBad((l) => [...l, { it, s }]);
    }).then(() => alive.current && setRun(false));
  };
  const dead = bad.filter((b) => b.s === 'dead').map((b) => b.it);
  return (
    <Sheet onClose={onClose} label={tr("Vérifier les chaînes")}>
      <div className="sheet-title">{tr("Vérifier les chaînes")}</div>
      <p className="muted" style={{ margin: '0 20px 12px', fontSize: '.86rem', lineHeight: 1.45 }}>{tr("Chaque chaîne de la liste affichée est ouverte un instant. Ne regarde pas la télé en même temps : beaucoup d'abonnements n'acceptent qu'une connexion.")}</p>
      {(run || done > 0) && (
        <div style={{ margin: '0 20px 14px' }}>
          <div className="progress-line"><div style={{ width: `${(done / Math.max(1, channels.length)) * 100}%` }} /></div>
          <div className="muted" style={{ fontSize: '.82rem', marginTop: 6 }}>{tr("{0} sur {1} vérifiées · sans réponse : {2}", [done, channels.length, dead.length])}</div>
        </div>
      )}
      <div style={{ display: 'flex', gap: 10, margin: '0 20px 12px', flexWrap: 'wrap' }}>
        {run ? <button className="btn btn-soft btn-sm" onClick={() => { alive.current = false; setRun(false); }}>{tr("Arrêter")}</button>
          : <button className="btn btn-primary btn-sm" onClick={start}><Icon name="refresh" size={16} /> {done ? tr("Recommencer") : tr("Vérifier {0} chaînes", [channels.length])}</button>}
        {!run && dead.length > 0 && <button className="btn btn-soft btn-sm" onClick={() => { hideChannels(dead); toast(tr("Chaînes masquées : {0}", [dead.length]), 'ok', { label: tr("Annuler"), run: () => hideChannels(dead, false) }); onClose(); }}><Icon name="eye-off" size={16} /> {tr("Masquer celles qui ne répondent pas")}</button>}
      </div>
      {bad.slice(0, 200).map(({ it, s }) => <SheetItem key={it.id} icon={<Icon name={s === 'dead' ? 'x' : 'alert'} size={18} />} label={it.title} right={s === 'dead' ? tr("Ne répond pas") : tr("Refusée pour l'instant")} />)}
    </Sheet>
  );
}

/** Équipes favorites et leurs prochains matchs dans le guide */
export function TeamsSheet({ onClose }: { onClose: () => void }) {
  const st = useStore(teamsStore);
  const [name, setName] = useState('');
  const [matches, setMatches] = useState<Match[] | null>(null);
  const key = st.names.join('|') + st.remind;
  useEffect(() => {
    let off = false;
    setMatches(null);
    remindMatches(true).then((m) => !off && setMatches(m)).catch(() => !off && setMatches([]));
    return () => {
      off = true;
    };
  }, [key]);
  const add = () => {
    const n = name.trim();
    if (n.length < 2) return;
    teamsStore.set((s) => (s.names.some((x) => x.toLowerCase() === n.toLowerCase()) ? s : { ...s, names: [...s.names, n] }));
    setName('');
  };
  return (
    <Sheet onClose={onClose} label={tr("Mes équipes")}>
      <div className="sheet-title">{tr("Mes équipes")}</div>
      <p className="muted" style={{ margin: '0 20px 12px', fontSize: '.86rem', lineHeight: 1.45 }}>{tr("Écris le nom comme dans le guide TV : l'app trouve les matchs et te prévient 5 minutes avant, avec la bonne chaîne.")}</p>
      <form style={{ display: 'flex', gap: 10, margin: '0 20px 12px' }} onSubmit={(e) => { e.preventDefault(); add(); }}>
        <input className="input" style={{ flex: 1 }} value={name} onChange={(e) => setName(e.target.value)} placeholder={tr("PSG, Toulouse, France…")} />
        <button className="btn btn-primary btn-sm" type="submit"><Icon name="plus" size={16} /> {tr("Ajouter")}</button>
      </form>
      {st.names.length > 0 && (
        <div className="chip-row" style={{ marginBottom: 10 }}>
          {st.names.map((n) => <button key={n} className="chip active" onClick={() => teamsStore.set((s) => ({ ...s, names: s.names.filter((x) => x !== n) }))} aria-label={tr("Retirer {0}", [n])}>{n} <Icon name="x" size={13} /></button>)}
        </div>
      )}
      <SheetItem icon={<Icon name="bell" size={20} />} label={tr("Me prévenir avant chaque match")} active={st.remind} right={st.remind ? tr("Activé") : tr("Désactivé")} onClick={() => teamsStore.set((s) => ({ ...s, remind: !s.remind }))} />
      {st.names.length > 0 && !matches && <div className="center" style={{ padding: 24 }}><div className="spinner sm" /></div>}
      {st.names.length > 0 && matches?.length === 0 && <p className="muted" style={{ margin: '10px 20px', fontSize: '.88rem' }}>{tr("Aucun match trouvé dans le guide pour les trois prochains jours.")}</p>}
      {matches?.map((m) => (
        <button key={`${m.channel.id}${m.program.start}`} className="list-item" style={{ margin: 0, width: '100%' }} onClick={() => { onClose(); navigate(m.program.start <= Date.now() ? routes.play(m.channel.id) : '/live'); }}>
          <div className="list-body">
            <div className="list-title">{m.program.title}{m.program.episodeTitle ? ` · ${m.program.episodeTitle}` : ''}</div>
            <div className="list-sub">{new Date(m.program.start).toLocaleString(locale, { weekday: 'long', hour: '2-digit', minute: '2-digit' })} · {m.channel.title}</div>
          </div>
        </button>
      ))}
    </Sheet>
  );
}

/** Enregistrer tout ce qui parle d'une équipe, d'un acteur, d'un sujet : on voit d'abord ce qui serait pris */
export function WordsSheet({ onClose }: { onClose: () => void }) {
  const rules = useStore(wordsStore);
  const [word, setWord] = useState('');
  const [desc, setDesc] = useState(true);
  const [look, setLook] = useState<{ rule: WordRule; hits: Hit[] | null } | null>(null);
  const search = (rule: WordRule) => {
    setLook({ rule, hits: null });
    void findWord(rule).catch(() => [] as Hit[]).then((hits) => setLook((l) => (l?.rule === rule ? { rule, hits } : l)));
  };
  const start = () => {
    if (!look) return;
    const { rule } = look;
    wordsStore.set((l) => [...l.filter((r) => r.word.toLowerCase() !== rule.word.toLowerCase()), rule]);
    setLook(null);
    setWord('');
    void planWords().then((n) => toast(n ? tr("Enregistrements programmés : {0}", [n]) : tr("« {0} » est surveillé : la prochaine diffusion sera enregistrée", [rule.word]), 'ok')).catch((e: Error) => toast(e.message, 'err'));
  };
  return (
    <Sheet onClose={onClose} label={tr("Enregistrer par mot-clé")}>
      <div className="sheet-title">{tr("Enregistrer par mot-clé")}</div>
      <p className="muted" style={{ margin: '0 20px 12px', fontSize: '.86rem', lineHeight: 1.45 }}>{tr("Une équipe, un acteur, un sujet : tout ce qui en parle sur tes chaînes est enregistré sur cet appareil. Le guide est relu à chaque ouverture de l'app.")}</p>
      <form style={{ display: 'flex', gap: 10, margin: '0 20px 8px' }} onSubmit={(e) => { e.preventDefault(); if (word.trim().length > 1) search({ word: word.trim(), desc, had: [] }); }}>
        <input className="input" style={{ flex: 1 }} value={word} onChange={(e) => { setWord(e.target.value); setLook(null); }} placeholder={tr("Louis de Funès, volley, volcans…")} aria-label={tr("Mot-clé")} />
        <button className="btn btn-primary btn-sm" type="submit" disabled={word.trim().length < 2}><Icon name="search" size={16} /> {tr("Chercher")}</button>
      </form>
      <SheetItem icon={<Icon name="info" size={20} />} label={tr("Chercher aussi dans les résumés")} active={desc} right={desc ? tr("Activé") : tr("Désactivé")} onClick={() => { setDesc(!desc); setLook(null); }} />
      {look && !look.hits && <div className="center" style={{ padding: 20 }}><div className="spinner sm" /></div>}
      {look?.hits && (
        <>
          <p style={{ margin: '10px 20px', fontWeight: 600 }}>{look.hits.length ? tr("Diffusions trouvées : {0}", [look.hits.length === MAX_HITS ? `${MAX_HITS}+` : look.hits.length]) : tr("Rien dans le guide pour l'instant")}</p>
          {look.hits.map((h) => <div key={`${h.channel.id}${h.program.start}`} className="list-item" style={{ margin: 0 }}><div className="list-body"><div className="list-title">{h.program.title}{h.program.episodeTitle ? ` · ${h.program.episodeTitle}` : ''}</div><div className="list-sub">{new Date(h.program.start).toLocaleString(locale, { weekday: 'long', hour: '2-digit', minute: '2-digit' })} · {h.channel.title}</div></div></div>)}
          <div style={{ margin: '10px 20px' }}><button className="btn btn-accent" onClick={start}><span className="rec-dot" /> {look.hits.length ? tr("Tout enregistrer, et les suivantes") : tr("Surveiller ce mot")}</button></div>
        </>
      )}
      {rules.map((r) => <SheetItem key={r.word} icon={<Icon name="x" size={20} />} label={r.word} right={tr("Ne plus enregistrer")} onClick={() => forgetWord(r.word)} />)}
    </Sheet>
  );
}
