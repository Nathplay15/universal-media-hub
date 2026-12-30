import { useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import { saveText } from '../lib/saveText';
import { cardKey, dueWords, forgetWord, review, wordsStore, type WordCard } from '../lib/words';
import { tr } from '../i18n';
import { Empty } from '../ui/Empty';
import { Icon } from '../ui/icons';
import { TopBar } from '../ui/Layout';
import { langName } from '../player/ListenSheet';

/** Mots gardés pendant un film : les revoir en cartes */
export default function WordsPage() {
  const all = useStore(wordsStore);
  const [deck, setDeck] = useState<WordCard[] | null>(null);
  const [n, setN] = useState(0);
  const [open, setOpen] = useState(false);
  const due = useMemo(() => dueWords(all), [all]);
  const card = deck?.[n];
  const answer = (known: boolean) => {
    review(card!, known);
    setOpen(false);
    // Oubliée : elle repasse à la fin de la série
    if (!known) setDeck((d) => [...d!, card!]);
    setN(n + 1);
  };
  const csv = () => {
    const q = (s = '') => `"${s.replace(/"/g, '""')}"`;
    return saveText('mediahub-words.csv', `\uFEFF${all.map((c) => [c.word, c.meaning, c.line, c.lineMeaning, c.from].map(q).join(';')).join('\n')}`, 'text/csv', tr("Mots enregistrés dans Téléchargements › MediaHub"));
  };
  return (
    <div className="page">
      <TopBar back title={tr("Mes mots")} />
      {card ? (
        <div className="flash">
          <div className="muted">{n + 1} / {deck!.length} · {langName(card.lang)}</div>
          <div className="flash-card">
            <h1 lang={card.lang}>{card.word}</h1>
            <p lang={card.lang}>{card.line}</p>
            {open && <><hr /><h2>{card.meaning}</h2><p>{card.lineMeaning}</p><small>{card.from}</small></>}
          </div>
          {open ? (
            <div className="row" key="answer">
              <button className="btn btn-soft" onClick={() => answer(false)}><Icon name="x" size={18} /> {tr("Oublié")}</button>
              <button className="btn btn-accent" autoFocus onClick={() => answer(true)}><Icon name="check" size={18} /> {tr("Je savais")}</button>
            </div>
          ) : <button key="show" className="btn btn-accent" autoFocus onClick={() => setOpen(true)}>{tr("Voir la réponse")}</button>}
        </div>
      ) : !all.length ? (
        <Empty icon="cc" title={tr("Aucun mot gardé")} text={tr("Pendant une vidéo : menu Lecture, « Comprendre cette phrase », puis touche un mot.")} />
      ) : (
        <>
          <h1 className="page-title">{tr("Mes mots")}</h1>
          <p className="page-sub">{deck ? tr("Bravo, c'est fini pour aujourd'hui.") : due.length ? tr("{0} à revoir aujourd'hui", [due.length]) : tr("Rien à revoir aujourd'hui.")}</p>
          <div style={{ padding: '14px var(--pad)', display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {due.length > 0 && <button className="btn btn-accent" onClick={() => { setDeck(due.slice(0, 30)); setN(0); setOpen(false); }}><Icon name="play" size={18} /> {tr("Réviser")}</button>}
            <button className="btn btn-soft" onClick={() => void csv()}><Icon name="download" size={18} /> {tr("Exporter (CSV)")}</button>
          </div>
          <div className="list">
            {all.map((c) => (
              <div key={cardKey(c)} className="list-item">
                <div className="list-body"><div className="list-title" lang={c.lang}>{c.word}</div><div className="list-sub">{c.meaning} · {c.from}</div></div>
                <button className="icon-btn" onClick={() => forgetWord(c)} aria-label={tr("Supprimer {0}", [c.word])}><Icon name="trash" size={18} /></button>
              </div>
            ))}
          </div>
        </>
      )}
      <div style={{ height: 30 }} />
    </div>
  );
}
