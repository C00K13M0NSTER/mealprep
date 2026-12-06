import { addDays, formatWeekRange, todayIso, weekdayIndex, weekLabel, weekStartOf } from '../../shared/dates';
import { IconButton } from '../components/ui';

/**
 * The week the app opens with: from Thursday on people plan the coming week,
 * before that the current one.
 */
export function defaultPlanWeek(today: string = todayIso()): string {
  const monday = weekStartOf(today);
  return weekdayIndex(today) >= 3 ? addDays(monday, 7) : monday;
}

export const isWeekStart = (value: string | undefined): value is string =>
  !!value && /^\d{4}-\d{2}-\d{2}$/.test(value) && weekStartOf(value) === value;

/** ‹ Nächste Woche · 7.–13. Dez ›; on a phone it spans the screen with the week in the middle. */
export function WeekNav({ weekStart, onChange }: { weekStart: string; onChange: (weekStart: string) => void }) {
  return (
    <div className="inline-flex items-center gap-1 max-sm:flex max-sm:w-full max-sm:justify-between" role="group" aria-label="Woche wählen">
      <IconButton icon="chevronLeft" label="Vorherige Woche" onClick={() => onChange(addDays(weekStart, -7))} />
      <div className="min-w-36 text-center leading-tight">
        <div className="font-bold">{weekLabel(weekStart)}</div>
        <div className="text-muted text-sm">{formatWeekRange(weekStart)}</div>
      </div>
      <IconButton icon="chevronRight" label="Nächste Woche" onClick={() => onChange(addDays(weekStart, 7))} />
    </div>
  );
}
