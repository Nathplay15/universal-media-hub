/** Heures calmes : les notifications tombant dans la plage (ex. 22:00 → 08:00) sont repoussées à sa fin */
const mins = (hhmm: string) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** Heure de livraison : maintenant, ou la fin des heures calmes si on est dedans (null = maintenant) */
export function quietUntil(from: string, to: string, now = new Date()): Date | null {
  const a = mins(from);
  const b = mins(to);
  if (a === null || b === null || a === b) return null;
  const n = now.getHours() * 60 + now.getMinutes();
  const inside = a < b ? n >= a && n < b : n >= a || n < b;
  if (!inside) return null;
  const end = new Date(now);
  end.setHours(Math.floor(b / 60), b % 60, 0, 0);
  if (end <= now) end.setDate(end.getDate() + 1);
  return end;
}
