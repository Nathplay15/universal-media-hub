import { describe, expect, it } from 'vitest';
import { quietUntil } from './quiet';

describe('heures calmes', () => {
  it('plage sur minuit', () => {
    expect(quietUntil('22:00', '08:00', new Date(2026, 5, 1, 23, 30))?.getTime()).toBe(new Date(2026, 5, 2, 8, 0).getTime());
    expect(quietUntil('22:00', '08:00', new Date(2026, 5, 1, 3, 0))?.getTime()).toBe(new Date(2026, 5, 1, 8, 0).getTime());
    expect(quietUntil('22:00', '08:00', new Date(2026, 5, 1, 12, 0))).toBeNull();
  });
  it('plage dans la journée, désactivée', () => {
    expect(quietUntil('13:00', '15:00', new Date(2026, 5, 1, 14, 0))?.getHours()).toBe(15);
    expect(quietUntil('', '', new Date())).toBeNull();
  });
});
