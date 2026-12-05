/** Date helpers working on ISO dates (YYYY-MM-DD) in UTC, so they behave identically in Worker and browser. */

const DAY_MS = 86_400_000;

export function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
}

export function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  return toIsoDate(new Date(parseIsoDate(iso).getTime() + days * DAY_MS));
}

/** 0 = Monday … 6 = Sunday */
export function weekdayIndex(iso: string): number {
  return (parseIsoDate(iso).getUTCDay() + 6) % 7;
}

/** Monday of the week containing the given date. */
export function weekStartOf(iso: string): string {
  return addDays(iso, -weekdayIndex(iso));
}

/** Today's date in Europe/Berlin as ISO string. */
export function todayIso(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Berlin',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  return parts;
}

export function isValidIsoDate(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  return toIsoDate(parseIsoDate(iso)) === iso;
}

export function weeksBetween(fromIso: string, toIso: string): number {
  return Math.round((parseIsoDate(toIso).getTime() - parseIsoDate(fromIso).getTime()) / (7 * DAY_MS));
}

const MONTHS_SHORT = ['Jan', 'Feb', 'März', 'Apr', 'Mai', 'Juni', 'Juli', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

/** "7.–13. Dez" or "28. Dez – 3. Jan" */
export function formatWeekRange(weekStart: string): string {
  const start = parseIsoDate(weekStart);
  const end = parseIsoDate(addDays(weekStart, 6));
  const endLabel = `${end.getUTCDate()}. ${MONTHS_SHORT[end.getUTCMonth()]}`;
  if (start.getUTCMonth() === end.getUTCMonth()) return `${start.getUTCDate()}.–${endLabel}`;
  return `${start.getUTCDate()}. ${MONTHS_SHORT[start.getUTCMonth()]} – ${endLabel}`;
}

export function formatDayMonth(iso: string): string {
  const d = parseIsoDate(iso);
  return `${d.getUTCDate()}. ${MONTHS_SHORT[d.getUTCMonth()]}`;
}

/** "Diese Woche", "Nächste Woche", "Letzte Woche" or the range. */
export function weekLabel(weekStart: string, today: string = todayIso()): string {
  const diff = weeksBetween(weekStartOf(today), weekStart);
  if (diff === 0) return 'Diese Woche';
  if (diff === 1) return 'Nächste Woche';
  if (diff === -1) return 'Letzte Woche';
  return `KW ${isoWeekNumber(weekStart)}`;
}

export function isoWeekNumber(iso: string): number {
  const date = parseIsoDate(iso);
  const thursday = new Date(date.getTime() + (3 - weekdayIndex(iso)) * DAY_MS);
  const firstJan = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 1));
  return Math.floor((thursday.getTime() - firstJan.getTime()) / (7 * DAY_MS)) + 1;
}
