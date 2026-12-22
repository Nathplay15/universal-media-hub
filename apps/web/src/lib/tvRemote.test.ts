// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { handleCommand, sourceKey, tvUrl } from './tvRemote';
import { remotePageHtml } from './remotePage';

describe('télécommande téléphone → TV', () => {
  it('adresse + code → URL complète', () => {
    expect(tvUrl('192.168.1.20:8740', 'K7M2PQ')).toBe('http://192.168.1.20:8740/?k=k7m2pq');
    expect(tvUrl('192.168.1.20', 'k7m2pq')).toBe('http://192.168.1.20:8740/?k=k7m2pq');
    expect(tvUrl('http://192.168.1.20:8741/?k=abcdef', '')).toBe('http://192.168.1.20:8741/?k=abcdef');
    expect(tvUrl('192.168.1.20', '12')).toBeNull();
    expect(tvUrl('', 'abcdef')).toBeNull();
  });
  it('même serveur reconnu sur deux appareils', () => {
    expect(sourceKey({ type: 'jellyfin', baseUrl: 'http://NAS:8096/' })).toBe(sourceKey({ type: 'jellyfin', baseUrl: 'nas:8096' }));
    expect(sourceKey({ type: 'jellyfin', baseUrl: 'nas:8096' })).not.toBe(sourceKey({ type: 'emby', baseUrl: 'nas:8096' }));
    expect(sourceKey({ type: 'smb', host: 'NAS', share: 'Films' })).toBe('smb|nas:/films');
  });
  it('page autonome', () => {
    const h = remotePageHtml('TV');
    expect(h).toContain('data-k="ok"');
    expect(h).not.toMatch(/<script[^>]+src=/);
  });
  it('flèches et OK pilotent l\'élément sélectionné', () => {
    document.body.innerHTML = '<button id="a">A</button>';
    const a = document.getElementById('a')!;
    a.focus();
    const keys: string[] = [];
    window.addEventListener('keydown', (e) => keys.push(e.key));
    const click = vi.fn();
    a.addEventListener('click', click);
    handleCommand({ cmd: 'key', k: 'down' });
    handleCommand({ cmd: 'key', k: 'ok' });
    expect(keys).toEqual(['ArrowDown', 'Enter']);
    expect(click).toHaveBeenCalledTimes(1);
    // OK déjà géré par l'app (preventDefault) : pas de deuxième clic
    const stop = (e: KeyboardEvent) => e.preventDefault();
    window.addEventListener('keydown', stop);
    handleCommand({ cmd: 'key', k: 'ok' });
    expect(click).toHaveBeenCalledTimes(1);
    window.removeEventListener('keydown', stop);
  });
  it('texte tapé dans le champ sélectionné', () => {
    document.body.innerHTML = '<input id="q">';
    const q = document.getElementById('q') as HTMLInputElement;
    q.focus();
    const seen: string[] = [];
    q.addEventListener('input', () => seen.push(q.value));
    handleCommand({ cmd: 'text', v: 'Dune' });
    expect(q.value).toBe('Dune');
    expect(seen).toEqual(['Dune']);
  });
});
