// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { cleanChapter } from './cleanChapter';

const B = 'http://localhost/book/ch1.xhtml';
const X = '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:xlink="http://www.w3.org/1999/xlink"><body>';

describe('EPUB chapters', () => {
  it('keeps text, structure and pictures', () => {
    const out = cleanChapter('<html><head><title>x</title></head><body><h1 id="a" class="t">Un</h1><p style="color:red" lang="fr">Deux <em>trois</em></p><img src="../i/1.jpg" alt="c"><ruby>漢<rt>かん</rt></ruby></body></html>', B);
    expect(out).toBe('<h1>Un</h1><p lang="fr">Deux <em>trois</em></p><img data-src="http://localhost/i/1.jpg" loading="lazy" alt="c"><ruby>漢<rt>かん</rt></ruby>');
  });
  it('turns an SVG cover into a picture', () => {
    expect(cleanChapter(`${X}<svg xmlns="http://www.w3.org/2000/svg"><image xlink:href="c.png"/></svg></body></html>`, B)).toBe('<img data-src="http://localhost/book/c.png" loading="lazy">');
  });
  it('keeps the text of unknown tags', () => {
    expect(cleanChapter('<body><p><font color="red">Il <foo>était</foo></font></p></body>', B)).toBe('<p>Il était</p>');
  });
  it('lets nothing run', () => {
    const bad = [
      '<body><img src=x onerror=alert(1)><script>alert(1)</script><a href="javascript:alert(1)">a</a></body>',
      '<body><svg><a xlink:href="javascript:alert(1)"><rect/></a><animate attributeName="href" values="javascript:alert(1)"/></svg></body>',
      '<body><math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;img src=1 onerror=alert(1)&gt;"></table></mtext></math></body>',
      `${X}<xmp><![CDATA[</xmp><img src=x onerror=alert(1)>]]></xmp></body></html>`,
      `${X}<foo><![CDATA[<img src=x onerror=alert(1)>]]></foo></body></html>`,
      `${X}<s:script xmlns:s="urn:x">alert(1)</s:script><s:iframe xmlns:s="urn:x" srcdoc="x"/></body></html>`,
      '<body><img src="javascript:alert(1)"><img src="data:text/html,x"><base href="//evil"><form action="//evil"><button formaction="javascript:alert(1)">x</button></form></body>',
    ];
    for (const h of bad) {
      const d = document.createElement('div');
      d.innerHTML = cleanChapter(h, B);
      const all = [...d.querySelectorAll('*')];
      expect(all.flatMap((e) => [...e.attributes]).filter((a) => /^on|href|action|srcdoc|style/i.test(a.name)), h).toEqual([]);
      expect(d.querySelector('script,svg,math,iframe,form,base,xmp,style,button'), h).toBeNull();
      expect(all.filter((e) => /javascript|text\/html/.test(e.getAttribute('data-src') ?? '')), h).toEqual([]);
    }
  });
});
