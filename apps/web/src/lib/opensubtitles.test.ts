import { describe, expect, it } from 'vitest';
import type { MediaItem } from '@umh/types';
import { osQuery, parseResults } from './opensubtitles';

const base = { provider: 'jf', id: 'jf:1' } as const;

describe('OpenSubtitles', () => {
  it('film avec identifiant TMDB, paramètres triés', () => {
    const q = osQuery({ ...base, type: 'movie', title: 'Dune', year: 2021, extra: { tmdbId: '438631' } } as MediaItem, 'fr,en');
    expect(q.toString()).toBe('languages=fr%2Cen&tmdb_id=438631');
  });
  it('épisode sans identifiant : titre de la série + numéros', () => {
    const q = osQuery({ ...base, type: 'episode', title: 'Pilote', seriesTitle: 'Lost', seasonNumber: 1, episodeNumber: 2 } as MediaItem, 'fr');
    expect(Object.fromEntries(q)).toEqual({ episode_number: '2', languages: 'fr', query: 'Lost', season_number: '1' });
  });
  it('film sans identifiant : titre + année', () => {
    const q = osQuery({ ...base, type: 'movie', title: 'Amélie', year: 2001 } as MediaItem, 'fr');
    expect(q.get('query')).toBe('Amélie');
    expect(q.get('year')).toBe('2001');
  });
  it('résultats : traductions automatiques en dernier, puis les plus téléchargés', () => {
    const r = parseResults({
      data: [
        { attributes: { language: 'fr', release: 'A', download_count: 10, machine_translated: true, files: [{ file_id: 1 }] } },
        { attributes: { language: 'fr', release: 'B', download_count: 5, files: [{ file_id: 2 }] } },
        { attributes: { language: 'en', release: 'C', download_count: 50, files: [{ file_id: 3 }] } },
        { attributes: { language: 'en', release: 'sans fichier', files: [] } },
      ],
    });
    expect(r.map((x) => x.release)).toEqual(['C', 'B', 'A']);
  });
});
