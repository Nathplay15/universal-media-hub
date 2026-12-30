import { describe, expect, it } from 'vitest';
import * as enM from '../i18n/en';
import * as esM from '../i18n/es';
import * as ptM from '../i18n/pt';
import * as deM from '../i18n/de';
import * as itlM from '../i18n/it';
import * as hansM from '../i18n/zh-Hans';
import * as hantM from '../i18n/zh-Hant';
import { parseVoice } from './voiceCmd';

const FR = "Dis « mets Arte », « avance de 5 minutes » ou « sous-titres en anglais ».";
const dicts: Record<string, Record<string, string>> = { fr: { [FR]: FR }, ...Object.fromEntries(Object.entries({ en: enM, es: esM, pt: ptM, de: deM, it: itlM, hans: hansM, hant: hantM }).map(([l, m]) => [l, Object.values(m)[0] as Record<string, string>])) };

/** Les exemples montrés doivent être compris tels quels */
describe('exemples de commandes vocales', () => {
  for (const [l, d] of Object.entries(dicts)) it(l, () => {
    const said = [...d[FR].matchAll(/[«“„「]\s?(.+?)\s?[»”“」]/g)].map((m) => m[1]);
    expect(said).toHaveLength(3);
    expect(said.map(parseVoice)).toEqual([{ do: 'play', what: 'Arte' }, { do: 'seek', by: 300 }, { do: 'subs', lang: 'en' }].map((x) => expect.objectContaining(x)));
  });
});
