const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#$%*+,-.:;=?@[]^_{|}~';

/** Couleur moyenne d'un BlurHash (caractères 3 à 6), sans décoder l'image : quasi gratuit, même sur une petite box */
export function averageColor(hash?: string): string | undefined {
  if (!hash || hash.length < 6) return undefined;
  let n = 0;
  for (const c of hash.slice(2, 6)) {
    const d = DIGITS.indexOf(c);
    if (d < 0) return undefined;
    n = n * 83 + d;
  }
  return n <= 0xffffff ? `#${n.toString(16).padStart(6, '0')}` : undefined;
}
