// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DirectSource } from '../direct/vault';

const calls: { url: string; body?: string; headers?: Record<string, string> }[] = [];
let answer: (path: string, body: string) => { status?: number; text?: string; headers?: Record<string, string> };
vi.mock('../direct/http', () => ({
  httpText: async (url: string, o: { rawBody?: string; headers?: Record<string, string> } = {}) => {
    calls.push({ url, body: o.rawBody, headers: o.headers });
    const r = answer(url.replace(/^https?:\/\/[^/]+/, ''), o.rawBody ?? '');
    const status = r.status ?? 200;
    return { status, ok: status < 300, text: r.text ?? '', headers: r.headers ?? {} };
  },
}));
const { artKey, bestArt } = await import('./gameArt');
const { FetchClient, qbState, secsOf } = await import('../direct/providers/fetcher');
afterEach(() => void (calls.length = 0));

describe('jaquettes', () => {
  it('reconnaît le même titre écrit autrement', () => {
    expect(artKey('Legend of Zelda, The - A Link to the Past (USA).sfc'.replace('.sfc', ''))).toBe(artKey('The Legend of Zelda_ A Link to the Past'));
    expect(artKey('Pokémon Rouge')).toBe(artKey('Pokemon Rouge (France)'));
    expect(artKey('Mario & Luigi')).toBe(artKey('Mario and Luigi [!]'));
    expect(artKey('Mega Man 2')).not.toBe(artKey('Mega Man 3'));
  });
  it('prend le fichier exact, sinon la bonne région, jamais un prototype', () => {
    const names = ['Tetris (Japan)', 'Tetris (Europe) (Proto)', 'Tetris (World)', 'Tetris (World) (Rev 1)', 'Tetris 2 (USA)'];
    expect(bestArt('Tetris (Japan).gb', names)).toBe('Tetris (Japan)');
    expect(bestArt('tetris.gb', names)).toBe('Tetris (World)');
    expect(bestArt('Tetris 9.gb', names)).toBeUndefined();
  });
});

const src = (type: string) => ({ id: type, type, name: type, baseUrl: 'http://nas:8080', username: 'moi', password: 'x&y', token: 'cle', enabled: true }) as unknown as DirectSource;

describe('qBittorrent', () => {
  it('états et durées', () => {
    expect(['downloading', 'stoppedDL', 'pausedDL', 'stalledUP', 'stoppedUP', 'uploading', 'checkingUP', 'metaDL', 'missingFiles'].map(qbState)).toEqual(['running', 'paused', 'paused', 'done', 'done', 'done', 'checking', 'waiting', 'failed']);
    expect(secsOf('0:10:05')).toBe(605);
    expect(secsOf('1:02:00:00')).toBe(93600);
    expect(secsOf('unknown')).toBeUndefined();
  });
  it('se connecte, se reconnecte une fois, et connaît les anciens noms', async () => {
    let logins = 0;
    let first = true;
    answer = (p, b) => {
      if (p.endsWith('/auth/login')) { logins++; expect(b).toBe('username=moi&password=x%26y'); return { text: 'Ok.', headers: { 'Set-Cookie': `QBT_SID_8080=s${logins}; path=/` } }; }
      if (first) { first = false; return { status: 403 }; }
      if (p.includes('torrents/info')) return { text: JSON.stringify([{ hash: 'a', name: 'A', state: 'downloading', progress: 0.5, size: 10, dlspeed: 7, eta: 60 }, { hash: 'b', name: 'B', state: 'pausedDL', progress: 0, size: 1, dlspeed: 0, eta: 8640000 }, { hash: 'c', name: 'C', state: 'uploading', progress: 1, size: 1, dlspeed: 0, eta: 8640000 }]) };
      if (p.endsWith('torrents/stop')) return { status: 404 };
      return {};
    };
    const c = new FetchClient(src('qbittorrent'));
    const l = await c.list();
    expect(logins).toBe(2);
    expect(calls.at(-1)!.headers!.Cookie).toBe('QBT_SID_8080=s2');
    expect(l).toMatchObject({ speed: 7, paused: false });
    await c.pause(true);
    // Ni ce qui est déjà en pause, ni ce qui est fini
    expect(calls.at(-1)).toMatchObject({ url: 'http://nas:8080/api/v2/torrents/pause', body: 'hashes=a' });
    await c.remove(l.list[2]);
    expect(calls.at(-1)!.body).toBe('hashes=c&deleteFiles=false');
  });
  it('mauvais mot de passe : message clair', async () => {
    answer = () => ({ text: 'Fails.' });
    await expect(new FetchClient({ ...src('qbittorrent'), id: 'z', password: 'non' }).list()).rejects.toThrow('incorrect');
  });
});

describe('SABnzbd', () => {
  it('file et historique', async () => {
    answer = (p) => p.includes('mode=history') ? { text: JSON.stringify({ history: { slots: [{ nzo_id: 'h1', name: 'Vieux', status: 'Failed', bytes: 5, fail_message: 'Repair failed' }, { nzo_id: 'h2', name: 'Fini', status: 'Completed', bytes: 9 }] } }) }
      : { text: JSON.stringify({ queue: { paused: false, kbpersec: '2048', slots: [{ nzo_id: 'n1', filename: 'Film', percentage: '40', mb: '100', timeleft: '0:01:00', status: 'Downloading' }, { nzo_id: 'n2', filename: 'Suite', percentage: '0', mb: '1', timeleft: '0:00:00', status: 'Queued' }] } }) };
    const c = new FetchClient(src('sabnzbd'));
    const { list, speed } = await c.list();
    expect(speed).toBe(2097152);
    expect(list.map((g) => [g.id, g.state, g.left])).toEqual([['n1', 'running', 60], ['n2', 'waiting', undefined], ['h1', 'failed', undefined], ['h2', 'done', undefined]]);
    await c.remove(list[2]);
    expect(calls.at(-1)!.url).toContain('mode=history&name=delete&value=h1');
    await c.pause(true, list[0]);
    expect(calls.at(-1)!.url).toContain('mode=queue&name=pause&value=n1');
  });
  it('clé refusée', async () => {
    answer = () => ({ text: '{"status": false, "error": "API Key Incorrect"}' });
    await expect(new FetchClient(src('sabnzbd')).version()).rejects.toThrow('Clé API refusée');
  });
});
