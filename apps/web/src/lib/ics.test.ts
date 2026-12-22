import { describe, expect, it } from 'vitest';
import { buildIcs } from './ics';

describe('export agenda', () => {
  it('événements sur la journée, texte échappé', () => {
    const s = buildIcs([{ uid: 'a/1', date: '2026-12-24T20:00:00', title: 'Série, S01E02', desc: 'Ligne 1\nLigne 2' }, { uid: 'x', date: 'pas une date', title: 'X' }], new Date('2026-12-22T10:00:00Z'));
    expect(s).toContain('DTSTART;VALUE=DATE:20261224');
    expect(s).toContain('DTEND;VALUE=DATE:20261225');
    expect(s).toContain('SUMMARY:Série\\, S01E02');
    expect(s).toContain('DESCRIPTION:Ligne 1\\nLigne 2');
    expect(s).toContain('UID:a_1@mediahub');
    expect(s.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(s.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
  });
});
