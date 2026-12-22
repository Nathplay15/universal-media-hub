// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const started: string[] = [];
vi.mock('../plugins', async (o) => ({
  ...(await o<object>()),
  Pair: { addListener: async () => ({ remove: async () => {} }), start: async () => ({ url: '', ip: '10.0.0.2', port: 8748, token: 'x' }), stop: async () => {}, reply: async () => {} },
  Downloads: { start: async (r: { fileName: string }) => (started.push(r.fileName), { id: started.length, path: `/m/${r.fileName}` }), status: async () => ({ items: [] }) },
}));
vi.mock('../direct/engine', async (o) => ({ ...(await o<object>()), getSources: async () => [{ id: 'jf-ici', type: 'jellyfin', baseUrl: 'http://srv:8096' }] }));

const A = 'a'.repeat(24);
const q = (t: string, x: object = {}, me = A) => JSON.stringify({ t, me, name: 'Pixel', ...x });

describe('appareils proches', () => {
  beforeEach(() => started.splice(0));
  it('rien ne répond avant l’accord, et un refus tient', async () => {
    const { Reception } = await import('./near');
    const answer = vi.fn(async () => ({ secret: 1 }));
    const r = new Reception('music', (_q, n) => n, answer);
    await r.open();
    expect(await r.reply(q('state'))).toEqual({ no: true });
    expect(await r.reply(q('join'))).toEqual({ wait: true });
    expect(await r.reply(q('join'))).toEqual({ wait: true });
    expect(r.store.get()!.waiting).toHaveLength(1);
    r.accept(r.store.get()!.waiting[0]);
    expect(await r.reply(q('join'))).toEqual({ ok: true });
    expect(await r.reply(q('state'))).toEqual({ secret: 1 });
    r.refuse(r.store.get()!.inside[0]);
    expect(await r.reply(q('state'))).toEqual({ no: true });
    expect(await r.reply(q('join'))).toEqual({ no: true });
    expect(answer).toHaveBeenCalledTimes(1);
    expect(await r.reply(q('join', {}, 'court'))).toEqual({});
  });
  it('modèle de l’appareil', async () => {
    const { modelOf } = await import('./near');
    expect(modelOf('Mozilla/5.0 (Linux; Android 14; Pixel 7 Build/UQ1A.240105.004; wv) AppleWebKit')).toBe('Pixel 7');
    expect(modelOf('Mozilla/5.0 (Linux; Android 9; AFTMM) AppleWebKit')).toBe('AFTMM');
    expect(modelOf('Mozilla/5.0 (X11; Linux x86_64)')).toBe('');
  });
  it('titre reçu : rangé sous le même serveur, sinon à part ; adresses étrangères refusées', async () => {
    const { takeItem } = await import('./transfer');
    const { downloadsStore } = await import('./downloads');
    const u = (n: string) => `http://10.0.0.5:4000/c/k${'0a'.repeat(16)}/${n}`;
    const w = { id: '0', source: 'jellyfin|http://srv:8096', localId: 'f1', item: { title: 'Film', type: 'movie' as const }, files: [{ url: u('media.mkv'), name: 'Film.mkv' }], bytes: 10 };
    expect(await takeItem(w, A)).toEqual({ ok: true });
    expect(downloadsStore.get()['jf-ici:f1'].item).toMatchObject({ id: 'jf-ici:f1', provider: 'jf-ici', title: 'Film' });
    expect(await takeItem(w, A)).toEqual({ ok: true, had: true });
    // Serveur inconnu ici, et même nom de fichier : rien n'est écrasé
    expect(await takeItem({ ...w, id: '1', source: 'plex|http://x', files: [...w.files, { url: u('b.mp3'), name: 'b.mp3', duration: 5 }] }, A)).toEqual({ ok: true });
    expect(started[1]).toMatch(/^Film \(\w+\)\.mkv$/);
    const rec = Object.values(downloadsStore.get()).find((d) => d.ref.startsWith('rec:'))!;
    expect(rec.parts).toHaveLength(2);
    expect(await takeItem({ ...w, id: '2', localId: 'f2', files: [{ url: 'http://evil.example/x', name: 'x' }] }, A)).toEqual({ ok: false });
    expect(started).toHaveLength(3);
  });
  it('petits écarts corrigés sans saut', async () => {
    const { steer } = await import('./party');
    expect(steer(5)).toEqual({ rate: 1 });
    expect(steer(100).rate).toBeCloseTo(0.975);
    expect(steer(-300).rate).toBeCloseTo(1.04);
    expect(steer(800).seek).toBe(true);
  });
});
