/** Fichier agenda (.ics) des prochaines sorties : à ouvrir avec Google Agenda, Samsung Agenda… */
export interface IcsEvent {
  uid: string;
  date: string;
  title: string;
  desc?: string;
}

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Lignes de plus de 75 octets repliées comme le veut la norme iCalendar */
function fold(line: string): string {
  const out: string[] = [];
  let cur = '';
  let bytes = 0;
  for (const ch of line) {
    const b = new TextEncoder().encode(ch).length;
    if (bytes + b > 74) {
      out.push(cur);
      cur = ' ';
      bytes = 1;
    }
    cur += ch;
    bytes += b;
  }
  out.push(cur);
  return out.join('\r\n');
}

const ymd = (d: Date) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;

export function buildIcs(events: IcsEvent[], now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//MediaHub//Agenda//FR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  for (const e of events) {
    const d = new Date(e.date);
    if (isNaN(d.getTime())) continue;
    // Journée entière : l'heure de diffusion des serveurs est rarement fiable
    const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
    lines.push(
      'BEGIN:VEVENT',
      `UID:${e.uid.replace(/[^\w.-]/g, '_')}@mediahub`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${ymd(d)}`,
      `DTEND;VALUE=DATE:${ymd(next)}`,
      fold(`SUMMARY:${esc(e.title)}`),
      ...(e.desc ? [fold(`DESCRIPTION:${esc(e.desc)}`)] : []),
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
