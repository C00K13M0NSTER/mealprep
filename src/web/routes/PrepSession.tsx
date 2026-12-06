import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, Navigate, useParams } from 'react-router';
import { formatDayMonth, weekdayIndex } from '../../shared/dates';
import { WEEKDAYS } from '../../shared/domain';
import type { PrepSessionDto, PrepTaskDto } from '../../shared/types';
import { Icon, type IconName } from '../components/icons';
import { Badge, Button, cx, EmptyState, Notice, PageHeader, PageLoader, Section } from '../components/ui';
import { api, errorMessage, keys } from '../lib/api';
import { isWeekStart } from '../lib/week';

const KINDS: Record<PrepTaskDto['kind'], { icon: IconName; label: string }> = {
  batch: { icon: 'pot', label: 'Auf Vorrat kochen' },
  chop: { icon: 'knife', label: 'Schnippeln' },
  cook: { icon: 'pan', label: 'Vorkochen' },
  store: { icon: 'box', label: 'Abfüllen' },
};

const weekdayOf = (date: string) => WEEKDAYS[weekdayIndex(date)] ?? '';

/** "35 Min", "1 Std", "1 Std 35 Min" */
function formatDuration(minutes: number): string {
  const rounded = Math.max(0, Math.round(minutes));
  const hours = Math.floor(rounded / 60);
  const rest = rounded % 60;
  if (hours === 0) return `${rest} Min`;
  return rest === 0 ? `${hours} Std` : `${hours} Std ${rest} Min`;
}

// Tasks have no id; kind and title identify them well enough to remember what is ticked off.
const taskKey = (task: PrepTaskDto) => `${task.kind}|${task.title}`;
const storageKey = (weekStart: string) => `mealprep:prep-done:${weekStart}`;

function loadDone(weekStart: string): string[] {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(storageKey(weekStart)) ?? '[]');
    return Array.isArray(stored) ? stored.filter((entry): entry is string => typeof entry === 'string') : [];
  } catch {
    return [];
  }
}

function BackLink({ weekStart }: { weekStart: string }) {
  return (
    <Link
      to={`/woche/${weekStart}`}
      className="text-forest-800 hover:bg-forest-100 mb-2 -ml-3 inline-flex min-h-11 items-center gap-1 rounded-full px-3 font-semibold"
    >
      <Icon name="chevronLeft" size={18} />
      Zurück zur Woche
    </Link>
  );
}

export function PrepSessionPage() {
  const { weekStart } = useParams();
  if (!isWeekStart(weekStart)) return <Navigate to="/woche" replace />;
  return <PrepSessionView key={weekStart} weekStart={weekStart} />;
}

function PrepSessionView({ weekStart }: { weekStart: string }) {
  const query = useQuery({ queryKey: keys.prep(weekStart), queryFn: () => api.prepSession(weekStart) });
  const session = query.data?.session ?? null;
  const hasTasks = !!session && session.tasks.length > 0;

  return (
    <div className="page">
      <BackLink weekStart={weekStart} />
      <PageHeader
        title="Vorkoch-Session"
        subtitle={
          hasTasks ? (
            <>
              {weekdayOf(session.prepDate)}, {formatDayMonth(session.prepDate)} <span aria-hidden="true">·</span> insgesamt ca.{' '}
              {formatDuration(session.totalMinutes)}
            </>
          ) : undefined
        }
      />
      {query.data ? (
        hasTasks ? (
          <PrepTimeline weekStart={weekStart} session={session} />
        ) : (
          <EmptyState
            icon="box"
            title="Diese Woche gibt es nichts vorzukochen"
            action={
              <Link
                to={`/woche/${weekStart}`}
                className="bg-accent text-forest-950 hover:bg-accent-strong inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-5 font-semibold transition-colors"
              >
                <Icon name="calendar" size={18} />
                Zur Woche
              </Link>
            }
          >
            Hier erscheinen Gerichte, die sich mindestens 2 Tage halten oder als „Gut zum Vorkochen“ markiert sind. Plant solche Gerichte ein, dann
            stellen wir euch einen Zeitplan zusammen.
          </EmptyState>
        )
      ) : query.isPending ? (
        <PageLoader label="Vorkoch-Session lädt …" />
      ) : (
        <Notice
          tone="error"
          action={
            <Button size="sm" onClick={() => query.refetch()}>
              Erneut versuchen
            </Button>
          }
        >
          {errorMessage(query.error)}
        </Notice>
      )}
    </div>
  );
}

function PrepTimeline({ weekStart, session }: { weekStart: string; session: PrepSessionDto }) {
  const [done, setDone] = useState<string[]>(() => loadDone(weekStart));
  const tasks = [...session.tasks].sort((a, b) => a.startMin - b.startMin);
  const doneCount = tasks.filter((task) => done.includes(taskKey(task))).length;

  const toggle = (key: string, checked: boolean) => {
    const next = checked ? [...done.filter((entry) => entry !== key), key] : done.filter((entry) => entry !== key);
    setDone(next);
    try {
      sessionStorage.setItem(storageKey(weekStart), JSON.stringify(next));
    } catch {
      // Storage can be unavailable (private mode); the ticks then live as long as the page.
    }
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
      <section aria-labelledby="vorkochen-zeitplan">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="vorkochen-zeitplan" className="text-lg">
            Zeitplan
          </h2>
          <p className="text-muted text-sm font-semibold">
            {doneCount} von {tasks.length} Schritten erledigt
          </p>
        </div>
        <ol>
          {tasks.map((task, index) => {
            const key = taskKey(task);
            const isDone = done.includes(key);
            const kind = KINDS[task.kind];
            return (
              <li key={`${key}|${index}`} className="flex gap-3 sm:gap-4">
                <div className="flex w-11 shrink-0 flex-col items-center" aria-hidden="true">
                  <span
                    className={cx(
                      'flex h-11 w-11 items-center justify-center rounded-full text-xl',
                      isDone ? 'bg-forest-800 text-white' : 'bg-accent-soft',
                    )}
                  >
                    {isDone ? <Icon name="check" size={20} strokeWidth={3} /> : <Icon name={kind.icon} size={20} />}
                  </span>
                  {index < tasks.length - 1 ? <span className="bg-forest-200 my-1 w-0.5 flex-1 rounded-full" /> : null}
                </div>
                <div className="card mb-4 min-w-0 flex-1 p-4">
                  <p className="section-title">
                    {task.startMin <= 0 ? 'ab Minute 0' : `+${formatDuration(task.startMin)}`} <span aria-hidden="true">·</span> {kind.label}
                  </p>
                  <label className="mt-1 flex min-h-11 cursor-pointer items-center gap-3">
                    <input
                      type="checkbox"
                      className="h-7 w-7 shrink-0 cursor-pointer"
                      checked={isDone}
                      onChange={(event) => toggle(key, event.currentTarget.checked)}
                    />
                    <span className={cx('text-lg leading-snug font-bold', isDone && 'text-muted line-through')}>{task.title}</span>
                  </label>
                  {task.detail ? <p className="text-muted mt-1">{task.detail}</p> : null}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
                      <Icon name="clock" size={15} />
                      ca. {formatDuration(task.minutes)}
                    </span>
                    {task.kind === 'batch' ? <Badge tone="accent">läuft nebenher</Badge> : null}
                    {isDone ? (
                      <Badge>
                        <Icon name="check" size={12} strokeWidth={3} /> Erledigt
                      </Badge>
                    ) : null}
                  </div>
                  {task.recipeTitles.length > 0 ? (
                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      <span className="text-muted text-sm">Für:</span>
                      {task.recipeTitles.map((title) => (
                        <Badge key={title}>
                          <span className="max-w-[11rem] truncate sm:max-w-[18rem]" title={title}>
                            {title}
                          </span>
                        </Badge>
                      ))}
                    </div>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
        {doneCount === tasks.length ? <Notice tone="success">Alles vorbereitet – die Woche kann kommen.</Notice> : null}
      </section>

      {session.recipes.length > 0 ? (
        <Section title="Das kocht ihr vor" description="Nach der Session stehen diese Gerichte fertig im Kühlschrank.">
          <ul>
            {session.recipes.map((recipe) => (
              <li key={`${recipe.id}|${recipe.date}`} className="border-line border-t py-2 first:border-t-0 first:pt-0">
                <Link
                  to={`/rezepte/${recipe.id}`}
                  className="text-forest-900 inline-flex min-h-11 items-center font-semibold underline decoration-forest-200 underline-offset-4 hover:decoration-forest-700"
                >
                  {recipe.title}
                </Link>
                <p className="text-muted text-sm">
                  für {weekdayOf(recipe.date)}, {formatDayMonth(recipe.date)} <span aria-hidden="true">·</span> hält{' '}
                  {recipe.keepsDays === 1 ? '1 Tag' : `${recipe.keepsDays} Tage`}
                </p>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
    </div>
  );
}
