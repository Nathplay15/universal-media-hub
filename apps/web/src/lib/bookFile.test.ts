// @vitest-environment jsdom
import { strToU8 as enc, zipSync } from 'fflate';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { blobSource, inside, openBook, openZip } from './bookFile';
import { parseOpds } from '../direct/providers/opds';

/** Même Uint8Array que celui du navigateur simulé */
const strToU8 = (s: string) => new Uint8Array([...enc(s)]);
const made: Blob[] = [];
beforeAll(() => {
  URL.createObjectURL = (b) => `blob:${made.push(b as Blob) - 1}`;
  URL.revokeObjectURL = () => {};
});
/** jsdom n'a pas Blob.arrayBuffer */
const file = (u: Uint8Array): Blob => ({ size: u.length, slice: (a: number, b: number) => ({ arrayBuffer: async () => u.slice(a, b).buffer }) }) as unknown as Blob;
const pic = (n: number) => new Uint8Array([0xff, 0xd8, n]);
const book = (pages: string[], spine = '') =>
  file(zipSync({
    'META-INF/container.xml': strToU8('<container><rootfiles><rootfile full-path="OEBPS/c.opf"/></rootfiles></container>'),
    'OEBPS/c.opf': strToU8(`<package xmlns="http://www.idpf.org/2007/opf"><manifest>${pages.map((_, i) => `<item id="p${i}" href="t/p%20${i}.xhtml"/>`).join('')}</manifest><spine ${spine}>${pages.map((_, i) => `<itemref idref="p${i}"/>`).join('')}</spine></package>`),
    'OEBPS/img/a.jpg': pic(7),
    ...Object.fromEntries(pages.map((p, i) => [`OEBPS/t/p ${i}.xhtml`, strToU8(p)])),
  }));

describe('livres en un fichier', () => {
  it('ZIP : fichiers stockés et compressés', async () => {
    const z = await openZip(blobSource(file(zipSync({ 'é.txt': strToU8('bonjour '.repeat(50)), 'b.bin': [pic(1), { level: 0 }] }))));
    expect(z.names).toEqual(['é.txt', 'b.bin']);
    expect(new TextDecoder().decode(await z.data('é.txt'))).toBe('bonjour '.repeat(50));
    expect([...(await z.data('b.bin'))]).toEqual([0xff, 0xd8, 1]);
  });
  it('CBZ : pages dans l’ordre naturel, sens manga', async () => {
    const r = await openBook({ key: 'x', blob: file(zipSync({ 'p10.jpg': pic(10), 'p2.jpg': pic(2), '__MACOSX/._p2.jpg': pic(0), 'ComicInfo.xml': strToU8('<ComicInfo><Manga>YesAndRightToLeft</Manga></ComicInfo>') })) });
    expect(r.count).toBe(2);
    expect(r.direction).toBe('rtl');
    expect(await r.resolveUrl!(0)).toMatch(/^blob:/);
    expect(made.at(-1)!.size).toBe(3);
  });
  it('EPUB manga : images, et sens de lecture', async () => {
    const r = await openBook({ key: 'x', blob: book(['<html><body><img src="../img/a.jpg"/></body></html>', '<html><body><svg><image xlink:href="../img/a.jpg"/></svg></body></html>'], 'page-progression-direction="rtl"') });
    expect([r.count, r.direction, !!r.book, !!r.other?.book]).toEqual([2, 'rtl', false, true]);
    expect(await r.resolveUrl!(1)).toMatch(/^blob:/);
  });
  it('EPUB roman : texte, images intégrées', async () => {
    const r = await openBook({ key: 'x', blob: book([`<p>${'mot '.repeat(80)}</p><img alt="x" src="../img/a.jpg">`, `<p>${'mot '.repeat(80)}</p>`]) });
    expect((await r.book!(0)).html).toMatch(/src="blob:\d+"/);
  });
  it('formats refusés clairement', async () => {
    await expect(openBook({ key: 'x', blob: file(strToU8('PKxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx')) })).rejects.toThrow(/illisible/);
    await expect(openBook({ key: 'x', blob: file(strToU8('n’importe quoi')) })).rejects.toThrow();
  });
  it('CBR : pages dans l’ordre, archive chiffrée refusée, mémoire rendue', async () => {
    const rar = file(strToU8('Rar!\u001a\u0007xxxxxxxxxxxxxxxxxxxxxxxx'));
    let locked = false;
    const close = vi.fn(async () => {});
    const page = (name: string) => ({ path: 'T1/', file: { name, extract: async () => { if (locked) throw new Error('crypt'); return new File([name], name); } } });
    vi.doMock('libarchive.js', () => ({ Archive: { init: () => {}, open: async () => ({ close, getFilesArray: async () => [page('10.jpg'), page('2.jpg'), page('lisez.txt')] }) } }));
    const b = await openBook({ key: 'x', blob: rar });
    expect(b.count).toBe(2);
    b.close!();
    expect(close).toHaveBeenCalledTimes(1);
    locked = true;
    await expect(openBook({ key: 'x', blob: rar })).rejects.toThrow(/mot de passe/);
    expect(close).toHaveBeenCalledTimes(2);
    vi.doUnmock('libarchive.js');
  });
  it('chemins relatifs', () => expect(inside('OEBPS/t/a b.xhtml', '../img/%C3%A9.jpg')).toBe('OEBPS/img/é.jpg'));
});

describe('OPDS', () => {
  const id = (s: string) => JSON.parse(decodeURIComponent(s.split(':b-')[1])) as { u: string; n?: number };
  it('Atom : rayons, livres, pages à la demande, suite, recherche', () => {
    const f = parseOpds(`<feed xmlns="http://www.w3.org/2005/Atom" xmlns:pse="http://vaemendis.net/opds-pse/ns"><title>Calibre</title>
      <link rel="search" type="application/atom+xml" href="/opds/search/{searchTerms}"/><link rel="next" type="application/atom+xml" href="?offset=2"/>
      <entry><title>Auteurs</title><link type="application/atom+xml;profile=opds-catalog" href="/opds/author"/></entry>
      <entry><title>Dune</title><author><name>F. Herbert</name></author><content type="html">&lt;b&gt;Un&lt;/b&gt; roman</content><link rel="http://opds-spec.org/image" href="/cover/1"/>
        <link rel="http://opds-spec.org/acquisition" type="application/x-mobipocket-ebook" href="/d/1/mobi"/><link rel="http://opds-spec.org/acquisition" type="application/epub+zip" href="/d/1/epub"/></entry>
      <entry><title>BD</title><link rel="http://vaemendis.net/opds-pse/stream" type="image/jpeg" href="/p?page={pageNumber}&amp;w={maxWidth}" pse:count="12"/></entry></feed>`, 'http://h/opds', 's');
    expect([f.title, f.next, f.search]).toEqual(['Calibre', 'http://h/opds?offset=2', 'http://h/opds/search/{searchTerms}']);
    expect(f.items.map((i) => i.type)).toEqual(['collection', 'comic', 'comic']);
    expect(f.items[1]).toMatchObject({ artist: 'F. Herbert', overview: 'Un roman', poster: 'http://h/cover/1' });
    expect(id(f.items[1].id)).toEqual({ u: 'http://h/d/1/epub' });
    expect(id(f.items[2].id)).toEqual({ u: 'http://h/p?page={pageNumber}&w={maxWidth}', n: 12 });
  });
  it('OPDS 2 (JSON)', () => {
    const f = parseOpds(JSON.stringify({ metadata: { title: 'C' }, links: [{ rel: 'search', href: '/s{?query}', templated: true }], navigation: [{ title: 'A', href: 'a' }], publications: [{ metadata: { title: 'L', author: { name: 'X' } }, links: [{ rel: 'http://opds-spec.org/acquisition/open-access', href: 'l.epub', type: 'application/epub+zip' }] }] }), 'http://h/o/', 's');
    expect(f.search).toBe('http://h/s?query={searchTerms}');
    expect(f.items.map((i) => [i.type, i.title, i.artist])).toEqual([['collection', 'A', undefined], ['comic', 'L', 'X']]);
  });
});
