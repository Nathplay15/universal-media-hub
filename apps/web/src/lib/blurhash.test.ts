import { expect, it } from 'vitest';
import { averageColor } from './blurhash';

it('couleur moyenne d’un BlurHash', () => {
  // Exemple de la documentation BlurHash
  expect(averageColor('LEHV6nWB2yk8pyo0adR*.7kCMdnj')).toBe('#979695');
  expect(averageColor('00TI:j')).toMatch(/^#[0-9a-f]{6}$/);
  expect(averageColor(undefined)).toBeUndefined();
  expect(averageColor('L E H')).toBeUndefined();
});
