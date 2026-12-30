import { describe, expect, it } from 'vitest';
import { duration, parseVoice } from './voiceCmd';

describe('commandes à la voix', () => {
  const cases: [string, unknown][] = [
    ['Mets Arte', { do: 'play', what: 'Arte' }],
    ['mets-moi le film Amélie', { do: 'play', what: 'Amélie' }],
    ['Je veux regarder Le Bureau des légendes', { do: 'play', what: 'Le Bureau des légendes' }],
    ['play The Office', { do: 'play', what: 'The Office' }],
    ['spiele Dark', { do: 'play', what: 'Dark' }],
    ['播放星际穿越', { do: 'play', what: '星际穿越' }],
    ['Cherche Interstellar', { do: 'search', what: 'Interstellar' }],
    ['search for Dune', { do: 'search', what: 'Dune' }],
    ['Avance de 5 minutes', { do: 'seek', by: 300 }],
    ['avance de dix secondes', { do: 'seek', by: 10 }],
    ['avance', { do: 'seek', by: 30 }],
    ['recule de 30 secondes', { do: 'seek', by: -30 }],
    ['reviens en arrière de 2 minutes', { do: 'seek', by: -120 }],
    ['go back 10 seconds', { do: 'seek', by: -10 }],
    ['skip forward one minute', { do: 'seek', by: 60 }],
    ['adelanta dos minutos', { do: 'seek', by: 120 }],
    ['zurück 30 Sekunden', { do: 'seek', by: -30 }],
    ['快进5分钟', { do: 'seek', by: 300 }],
    ['va à 1 heure 20', { do: 'jump', to: 4800 }],
    ['go to 45 minutes', { do: 'jump', to: 2700 }],
    ['pause', { do: 'pause' }],
    ['Mets en pause', { do: 'pause' }],
    ['stop', { do: 'pause' }],
    ['Reprends', { do: 'resume' }],
    ['Épisode suivant', { do: 'next' }],
    ['next episode', { do: 'next' }],
    ['nächste Folge', { do: 'next' }],
    ['sous-titres en anglais', { do: 'subs', lang: 'en' }],
    ['mets les sous-titres', { do: 'subs', lang: '' }],
    ['enlève les sous-titres', { do: 'subs', lang: 'off' }],
    ['turn off subtitles', { do: 'subs', lang: 'off' }],
    ['subtítulos en español', { do: 'subs', lang: 'es' }],
    ['audio en japonais', { do: 'audio', lang: 'ja' }],
    ['mets en français', { do: 'audio', lang: 'fr' }],
    ['ouvre les téléchargements', { do: 'open', to: '/downloads' }],
    ['va dans ma liste', { do: 'open', to: '/mylist' }],
    ['ouvre les réglages', { do: 'open', to: '/settings' }],
    ['accueil', { do: 'open', to: '/' }],
    // Des titres qui ressemblent à des commandes restent des recherches
    ['Interstellar', { do: 'search', what: 'Interstellar' }],
    ['The French Dispatch', { do: 'search', what: 'The French Dispatch' }],
    ['Lost in Translation', { do: 'search', what: 'Lost in Translation' }],
    ['60 secondes chrono', { do: 'search', what: '60 secondes chrono' }],
    ['Lisa', { do: 'search', what: 'Lisa' }],
    ['Playtime', { do: 'search', what: 'Playtime' }],
    ['Home Alone', { do: 'search', what: 'Home Alone' }],
    ['Retour vers le futur', { do: 'search', what: 'Retour vers le futur' }],
    ['', { do: 'search', what: '' }],
  ];
  it.each(cases)('%s', (said, want) => expect(parseVoice(said)).toEqual(want));
  it('durées', () => {
    expect(duration('une minute 30')).toBe(90);
    expect(duration('1 h 20 min')).toBe(4800);
    expect(duration('deux heures 5 minutes')).toBe(7500);
    expect(duration('rien')).toBe(0);
  });
});
