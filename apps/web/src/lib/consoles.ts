/**
 * Consoles jouables dans l'app : nom chez RomM → programme d'émulation (EmulatorJS 4.2.3).
 * Les programmes sont téléchargés à la première partie depuis le registre npm, à version fixe ; l'empreinte attendue est ici.
 */
export const ENGINE = { pkg: 'emulatorjs', version: '4.2.3', sha: '7z3qaA4LwyurhuGvdMUDF9xJpEbxC3SNy9+E9tSaOsRo8FCS2QXam/0k/lc9kqHWRFIlLKWahNjPAStyL0rFnw==' };

/** Programme : empreinte SHA-512 de l'archive et taille en octets */
export const CORES: Record<string, { sha: string; size: number }> = {
  fceumm: { sha: 'XX9Vv2N/hzp0TstNMCTSppEs+sg+1lpJpPdSDuRqIO/cwdt7dUcF+WjNX1yQJLRbP5+XwcNHZ6K4BKy8CJpndQ==', size: 4331716 },
  snes9x: { sha: 'JTe9Rv9eOuCkgkG4ILwuCZUqNcVI3m9ju1NHTTjridUlFgJSqL4DUqF/vLKN9olCpsqlJFfcCayAOoikJxefwA==', size: 4499073 },
  gambatte: { sha: 'Oq3AJL9SKnMsNAmtAP2eN934TQts3NHeaAe0z1BO9Lx/L3xDZKLpxL+XwgcSXIrl4Sx1oXxYEUwD7JjPEQ0DGg==', size: 3986386 },
  mgba: { sha: 'daiHzZQKEr+P9fra7j5YoEAXiyYUEtBhFQ8EAV/SeCtrkvqtayU7GQ9LYgoSgzkKSwsbNSskApqGuA9EGARYPA==', size: 4343507 },
  desmume2015: { sha: 'GpSuu7/q4yIEbBGrZUlJV3CHoH/b+cNs9Xn0PnC2WTkIuQgEcD5FxUFLup+v208tEKB3bPxXeaLX72i13bkspQ==', size: 4293512 },
  beetle_vb: { sha: '/e6qkA/spYw27qDmzxMiMW5ic36N5W1AVU3Qki8BTZGWKXDseZtNuV/zlPts9rwtTuH8k4+fsQLF+dHp905+/Q==', size: 3548779 },
  genesis_plus_gx: { sha: 'D1e2XA2CPRAjfr0JurpXJgR9dePxl/xHtaE8v1T9BqD9A3DLfobIFWsWU9jCFS4NfUxCvcLdTYdY/We3QzvcTw==', size: 4936035 },
  smsplus: { sha: '93G2pY9HJVl5pImoIQbDhtswVkX9aIgrrihdGTFHqurhisYHl74XCpzmCoMzdB5UMx09nFW12S+n+bLTIuiLrA==', size: 3537452 },
  picodrive: { sha: 'FUxeHeJIIKi4XG+UdOoCARDjH7hV11XLb6LFUO644F7Ri08veGqMQkOJAoCP8uXGxa/JdgS7SXqc0a40+vLv2w==', size: 4261449 },
  pcsx_rearmed: { sha: 'mMbl/NszCryFI15X5QniOqLNL7YGZ6tLP24gr5y1q2ekFOIbtc39BcVTMDEwRndNGovh2nPoCcMjB+W3fgQCog==', size: 4280639 },
  mupen64plus_next: { sha: 'HnnEXbOEpYxD7f2wUJQLxWUpEB0bT2kC56u5s7PLyj/xNI5ckQKka5+ay1QhU2fOv2BuPRwjjhlzmVJmk5e3hw==', size: 5961153 },
  stella2014: { sha: 'bs5az26pMrM6jswhZ5YxBXLpIwclwfdnWVbaEpip7yjJFQHactL7KYH7hVLts0JWDnfEK2lNxh4zlTfI6HAHmQ==', size: 4327904 },
  a5200: { sha: '/9yS0/MKHp/wO9iuxWfWTGUwiVNKykEOb7fEN5UM9BfIVQ1SAqep4Ji+TigmYW4weH/mASvYzON9ett3dmD6oQ==', size: 3640959 },
  prosystem: { sha: 'Dd+gkjtXzzO4vNRKh1AtwUL8iKveQgz3Oy+ENx7uUvpUYAoQc/UT5aDfKP5vwgJJOg6ErwDH1ShC0WW100YvZQ==', size: 3528258 },
  handy: { sha: 'miv2nSSVIIHFcGeEdeO7BpYKsljL1j+0an4BO7xw44s9iUp2PZnHiY1mHWUIOzf4o22VuiXd/TvHOKUGaEYMNw==', size: 3566963 },
  virtualjaguar: { sha: 'aZ5oWVrLrXwyVByK11jgcrcdqKM4MfhDucucuBk4duO2blHB8TS8f1XYUDbz0/N44Wl5+sphc5U5IaiXgvdFQw==', size: 3886831 },
  mednafen_ngp: { sha: 'q/BhrhIk1+yGQ8zXPHaRXMm7Bqgu+7RkRTwbnUSlH3E/ybj8npA3SOP8tvA8TK2ceZU2F5pWdDAwp3dzR3iikg==', size: 3607427 },
  mednafen_wswan: { sha: 'ePj0OoSTErXS171PCUsiZl3OrfPJVwupvRYFiMSzu6K2UaQjK3ESThWf8Rh1niJt1F1OQyjQENAeElSm0IcojQ==', size: 3633675 },
  mednafen_pce: { sha: 'PwnQAKKxWT8m8dUscH4VX8jcClvgxgR/NkE6FxNE8qiRDyBH3Jze7+tF9+UdWLoJRBwssR5knd7o/Es9xIlU6A==', size: 4107337 },
  mednafen_pcfx: { sha: 'o7AfEktQ7xjH8Dj6Np9J4EyGfXgHCcsKqc32vCL6Wts1luCsSApMR+ZcGX5n0u231GtZMU3UJaesNKmSocFXLw==', size: 3934588 },
  opera: { sha: 'cJSZXUAtHF2DLznDEFfo5Owuc9YQh5pg1qCb1TDhtkDZ4Q4za1dTIM0WZYbARd7IN83OX1UB2wd03BSDmCQAFQ==', size: 3534116 },
  yabause: { sha: '12JwbgwoS1l4+KbsQ0jcIU71jVhn5XgXN80/1Fc8aZE4i4sEQatYKU3dZSMBlIJZaWgRN76PEjQymASMJA9/4w==', size: 4084451 },
  gearcoleco: { sha: 'todwg9FhUzIBe1xkut+HOKmXvwIHgLSNKwERJm2yfJMY7gx/S1MHITHWWUHL3qxSmApacEucr9nZfpuTqVcjpA==', size: 3685810 },
  fbneo: { sha: '54Yx8Kcq8DH42caTakws3pMUZc6UkBNqtZgg7Q04lNmWWc/W0wPGN0gHxG90xmlOFGHHtxp9QnicBb1NXMjGWg==', size: 32912830 },
  puae: { sha: 'at/pvoBtpVsMlUyG3LCFOX6iGP4wQzbSaiATrJe8ydiuJVTH/2Eta6veMX6VUsEKd6ClU8SnTMOjqXn70qIqPg==', size: 16633554 },
  vice_x64sc: { sha: 'gNnVRa/aXmzMXp1+7WXdlW7nIx21O2lS2j4eFt5dun8U6XnSKsqSpsyguJiotlKxzEGtzuE0BZRdSnh/YJQdFA==', size: 6230649 },
};

export interface Console { core: string; /** Nom de la console dans EmulatorJS (commandes tactiles adaptées) */ system: string }

const LIST: [system: string, core: string, slugs: string[]][] = [
  ['nes', 'fceumm', ['nes', 'famicom', 'fds']],
  ['snes', 'snes9x', ['snes', 'sfam', 'super-famicom', 'sufami-turbo']],
  ['gb', 'gambatte', ['gb', 'gbc']],
  ['gba', 'mgba', ['gba']],
  ['desmume2015', 'desmume2015', ['nds']],
  ['vb', 'beetle_vb', ['virtualboy']],
  ['n64', 'mupen64plus_next', ['n64']],
  ['segaMD', 'genesis_plus_gx', ['genesis', 'genesis-slash-megadrive', 'megadrive', 'sega-mega-drive-slash-genesis']],
  ['segaMS', 'smsplus', ['sms', 'sega-master-system', 'sega-mark-iii', 'sg1000']],
  ['segaGG', 'genesis_plus_gx', ['gamegear']],
  ['segaCD', 'genesis_plus_gx', ['segacd']],
  ['sega32x', 'picodrive', ['sega32']],
  ['segaSaturn', 'yabause', ['saturn']],
  ['psx', 'pcsx_rearmed', ['psx', 'ps', 'ps-one']],
  ['atari2600', 'stella2014', ['atari2600']],
  ['atari5200', 'a5200', ['atari5200']],
  ['atari7800', 'prosystem', ['atari7800']],
  ['lynx', 'handy', ['lynx', 'atari-lynx']],
  ['jaguar', 'virtualjaguar', ['jaguar', 'atari-jaguar']],
  ['ngp', 'mednafen_ngp', ['neo-geo-pocket', 'neo-geo-pocket-color']],
  ['ws', 'mednafen_wswan', ['wonderswan', 'wonderswan-color']],
  ['pce', 'mednafen_pce', ['tg16', 'turbografx16--1', 'turbografx-cd', 'turbografx-16-slash-pc-engine-cd', 'pc-engine-cd']],
  ['pcfx', 'mednafen_pcfx', ['pc-fx']],
  ['3do', 'opera', ['3do']],
  ['coleco', 'gearcoleco', ['colecovision']],
  ['arcade', 'fbneo', ['arcade', 'fbneo', 'neogeoaes', 'neogeomvs', 'cps1', 'cps2', 'cps3']],
  ['amiga', 'puae', ['amiga']],
  ['c64', 'vice_x64sc', ['c64']],
];
const BY_SLUG = new Map(LIST.flatMap(([system, core, slugs]) => slugs.map((s) => [s, { system, core }] as const)));

export const consoleFor = (slug?: string): Console | undefined => BY_SLUG.get(slug ?? '');
/** Consoles assez légères pour garder les dernières secondes en mémoire */
export const REWINDS = new Set(['fceumm', 'snes9x', 'gambatte', 'mgba', 'genesis_plus_gx', 'smsplus', 'stella2014', 'prosystem', 'handy', 'mednafen_ngp', 'mednafen_wswan', 'mednafen_pce', 'gearcoleco']);

/** Consoles à choisir pour un fichier du téléphone, et extensions qui suffisent à la reconnaître */
export const CONSOLES: [slug: string, name: string, exts: string][] = [
  ['nes', 'NES', 'nes unf unif'], ['fds', 'Famicom Disk System', 'fds'], ['snes', 'Super Nintendo', 'sfc smc fig swc'], ['n64', 'Nintendo 64', 'n64 z64 v64'],
  ['gb', 'Game Boy', 'gb'], ['gbc', 'Game Boy Color', 'gbc'], ['gba', 'Game Boy Advance', 'gba'], ['nds', 'Nintendo DS', 'nds'], ['virtualboy', 'Virtual Boy', 'vb'],
  ['sms', 'Master System', 'sms sg'], ['genesis', 'Mega Drive', 'md gen smd 68k'], ['segacd', 'Mega-CD', ''], ['sega32', '32X', '32x'], ['saturn', 'Saturn', ''], ['gamegear', 'Game Gear', 'gg'],
  ['psx', 'PlayStation', 'pbp'], ['arcade', 'Arcade', ''], ['neogeoaes', 'Neo Geo', ''], ['tg16', 'PC Engine', 'pce'], ['neo-geo-pocket-color', 'Neo Geo Pocket', 'ngp ngc'], ['wonderswan-color', 'WonderSwan', 'ws wsc'],
  ['atari2600', 'Atari 2600', 'a26'], ['atari5200', 'Atari 5200', 'a52'], ['atari7800', 'Atari 7800', 'a78'], ['lynx', 'Lynx', 'lnx'], ['jaguar', 'Jaguar', 'j64 jag'],
  ['colecovision', 'ColecoVision', 'col'], ['3do', '3DO', ''], ['pc-fx', 'PC-FX', ''], ['amiga', 'Amiga', 'adf'], ['c64', 'Commodore 64', 'd64 t64 prg'],
];
const BY_EXT = new Map(CONSOLES.flatMap(([slug, , exts]) => exts.split(' ').filter(Boolean).map((e) => [e, slug] as const)));
/** Console d'un fichier, d'après son nom ; rien si plusieurs sont possibles (.zip, .bin, .iso…) */
export const slugOfFile = (name: string): string | undefined => BY_EXT.get(/\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? '');
export const consoleName = (slug: string): string => CONSOLES.find((c) => c[0] === slug)?.[1] ?? slug;

/** Consoles à disque : sans le BIOS d'origine, le jeu ne démarre pas (ou mal) */
export const NEEDS_BIOS = new Set(['segaCD', 'segaSaturn', 'pcfx', '3do', 'atari5200']);
