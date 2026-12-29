// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { learnShows, showName, showRulesStore } from './showRecorder';

it('names shows like ShowPlanner.java does', () => {
  const same = { 'Plus belle la vie, encore plus (S2 E14)': 'plus belle la vie encore plus', "N'oubliez pas les paroles !": 'n oubliez pas les paroles', 'Élément 3 Ep. 12/24': 'element 3', 'Dr House saison 4': 'dr house', 'Lost [VOST] S01E02': 'lost', '24 heures': '24 heures' };
  for (const [a, b] of Object.entries(same)) expect(showName(a)).toBe(b);
});

it('keeps what was planned while the app was closed', () => {
  showRulesStore.set([{ channel: { id: 's:1', title: 'Une' } as never, title: 'Lost', seen: [1], had: ['a'] }]);
  const l = [{ channel: 's:1', title: 'Lost', learned: [{ start: 1, episode: 'a' }, { start: 2, episode: 'b' }] }, { channel: 's:2', title: 'Lost', learned: [{ start: 9, episode: 'z' }] }];
  learnShows(l);
  learnShows(l);
  expect(showRulesStore.get()[0]).toMatchObject({ seen: [1, 2], had: ['a', 'b'] });
});
