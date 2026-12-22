import { describe, expect, it } from 'vitest';
import { isAudioDescription, langCode, pickAudio, pickSub } from './showPrefs';

const tracks = [
  { label: 'English 5.1', language: 'eng', default: true },
  { label: 'Français 5.1', language: 'fre' },
  { label: 'Français AD (audiodescription)', language: 'fre' },
];

describe('préférences par série', () => {
  it('codes de langue', () => {
    expect(langCode('fre')).toBe('fr');
    expect(langCode('fr-FR')).toBe('fr');
    expect(langCode('eng')).toBe('en');
    expect(langCode(undefined)).toBe('');
  });
  it('audiodescription', () => {
    expect(isAudioDescription({ label: 'Français AD (audiodescription)' })).toBe(true);
    expect(isAudioDescription({ label: 'Français 5.1' })).toBe(false);
  });
  it('piste audio', () => {
    expect(pickAudio(tracks, {}, false)).toBe(-1);
    expect(pickAudio(tracks, { audioLang: 'fr' }, false)).toBe(1);
    expect(pickAudio(tracks, { audioLang: 'fr' }, true)).toBe(2);
    expect(pickAudio(tracks, { audioLang: 'fr', audioLabel: 'Français 5.1' }, true)).toBe(1);
    expect(pickAudio(tracks, { audioLang: 'en' }, false)).toBe(-1);
    // Langue absente : rien ne change
    expect(pickAudio(tracks, { audioLang: 'de' }, false)).toBe(-1);
    // Défaut déjà dans la bonne langue : gardé
    expect(pickAudio([{ label: 'FR stéréo', language: 'fre' }, { label: 'FR 5.1', language: 'fre', default: true }], { audioLang: 'fr' }, false)).toBe(-1);
    expect(pickAudio([tracks[0]], { audioLang: 'fr' }, false)).toBe(-1);
  });
  it('sous-titres', () => {
    const subs = [{ label: 'English', language: 'eng' }, { label: 'Français (forcés)', language: 'fre' }, { label: 'Français', language: 'fre' }];
    expect(pickSub(subs, {})).toBeUndefined();
    expect(pickSub(subs, { subLang: 'off' })).toBe(-1);
    expect(pickSub(subs, { subLang: 'fr' })).toBe(2);
    expect(pickSub(subs, { subLang: 'fr', subForced: true })).toBe(1);
    expect(pickSub(subs, { subLang: 'de' })).toBeUndefined();
  });
});
