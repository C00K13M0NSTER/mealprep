import { useQuery } from '@tanstack/react-query';
import { Link, Navigate, useParams } from 'react-router';
import { addDays, formatDayMonth, formatWeekRange } from '../../shared/dates';
import { WEEKDAYS } from '../../shared/domain';
import type { NutritionDayDto, PlanDto } from '../../shared/types';
import { Icon } from '../components/icons';
import { Button, cx, EmptyState, Notice, PageHeader, PageLoader } from '../components/ui';
import { api, errorMessage, keys } from '../lib/api';
import { isWeekStart } from '../lib/week';

// The letters tie the bar segments to the legend, so the chart does not rely on colour.
const MACROS = [
  { key: 'proteinPct', label: 'Eiweiß', letter: 'E', color: 'bg-forest-900 text-white' },
  { key: 'carbsPct', label: 'Kohlenhydrate', letter: 'K', color: 'bg-forest-600 text-white' },
  { key: 'fatPct', label: 'Fett', letter: 'F', color: 'bg-accent text-forest-950' },
] as const;

const whole = (value: number) => Math.round(value).toLocaleString('de-DE');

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

export function NutritionPage() {
  const { weekStart } = useParams();
  if (!isWeekStart(weekStart)) return <Navigate to="/woche" replace />;
  return <NutritionView weekStart={weekStart} />;
}

function NutritionView({ weekStart }: { weekStart: string }) {
  const nutrition = useQuery({ queryKey: keys.nutrition(weekStart), queryFn: () => api.nutrition(weekStart) });
  const plan = useQuery({ queryKey: keys.plan(weekStart), queryFn: () => api.plan(weekStart) });
  const error = (plan.data ? null : plan.error) ?? (nutrition.data ? null : nutrition.error);

  return (
    <div className="page">
      <BackLink weekStart={weekStart} />
      <PageHeader title="Nährwerte" subtitle={`Woche vom ${formatWeekRange(weekStart)}`} />
      {plan.data && nutrition.data ? (
        plan.data.plan && plan.data.plan.entries.length > 0 ? (
          <Dashboard weekStart={weekStart} plan={plan.data.plan} days={nutrition.data.days} />
        ) : (
          <EmptyState
            icon="chart"
            title="Für diese Woche gibt es noch keinen Plan"
            action={
              <Link
                to={`/woche/${weekStart}`}
                className="bg-accent text-forest-950 hover:bg-accent-strong inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-5 font-semibold transition-colors"
              >
                <Icon name="calendar" size={18} />
                Zur Wochenplanung
              </Link>
            }
          >
            Sobald Gerichte geplant sind, seht ihr hier Kalorien und Makros der Woche.
          </EmptyState>
        )
      ) : error ? (
        <Notice
          tone="error"
          action={
            <Button
              size="sm"
              onClick={() => {
                void plan.refetch();
                void nutrition.refetch();
              }}
            >
              Erneut versuchen
            </Button>
          }
        >
          {errorMessage(error)}
        </Notice>
      ) : (
        <PageLoader label="Nährwerte laden …" />
      )}
    </div>
  );
}

function Dashboard({ weekStart, plan, days }: { weekStart: string; plan: PlanDto; days: NutritionDayDto[] }) {
  const { stats } = plan;
  const byDate = new Map(days.map((day) => [day.date, day]));
  const week = WEEKDAYS.map((weekday, index) => {
    const date = addDays(weekStart, index);
    return { weekday, date, day: byDate.get(date) ?? null };
  });
  const planned = week.flatMap((row) => (row.day ? [row.day] : []));
  const maxKcal = Math.max(0, ...planned.map((day) => day.kcal));
  const avgDayKcal = planned.length ? planned.reduce((sum, day) => sum + day.kcal, 0) / planned.length : null;

  // Leftover meals repeat a recipe; count every recipe once.
  const recipes = [...new Map(plan.entries.map((entry) => [entry.recipe.id, entry.recipe])).values()];
  const estimated = recipes.filter((recipe) => recipe.kcal !== null && recipe.nutritionEstimated).length;
  const missing = recipes.filter((recipe) => recipe.kcal === null).length;

  const macros = MACROS.flatMap((macro) => {
    const percent = stats[macro.key];
    return percent === null ? [] : [{ ...macro, percent }];
  });

  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <section className="card p-5" aria-labelledby="naehrwerte-kcal">
          <h2 id="naehrwerte-kcal" className="section-title">
            Ø kcal pro Portion
          </h2>
          {stats.avgKcal !== null ? (
            <p className="mt-2 text-4xl font-extrabold tabular-nums">
              {whole(stats.avgKcal)} <span className="text-muted text-base font-semibold">kcal</span>
            </p>
          ) : (
            <p className="text-muted mt-2">Keine Angaben</p>
          )}
          <p className="text-muted mt-1 text-sm">Durchschnitt über alle geplanten Gerichte</p>
        </section>

        <section className="card p-5" aria-labelledby="naehrwerte-makros">
          <h2 id="naehrwerte-makros" className="section-title">
            Makro-Verteilung
          </h2>
          {macros.length === MACROS.length ? (
            <>
              <div className="mt-3 flex h-9 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
                {macros.map((macro) => (
                  <div
                    key={macro.key}
                    className={cx('flex min-w-0 basis-0 items-center justify-center text-sm font-bold whitespace-nowrap', macro.color)}
                    style={{ flexGrow: macro.percent }}
                  >
                    {macro.percent >= 12 ? `${macro.letter} ${macro.percent} %` : null}
                  </div>
                ))}
              </div>
              <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
                {macros.map((macro) => (
                  <li key={macro.key} className="flex items-center gap-2">
                    <span
                      className={cx('inline-flex h-6 w-6 items-center justify-center rounded-md text-xs font-bold', macro.color)}
                      aria-hidden="true"
                    >
                      {macro.letter}
                    </span>
                    <span>
                      {macro.label} <span className="font-bold tabular-nums">{macro.percent} %</span>
                    </span>
                  </li>
                ))}
              </ul>
              <p className="text-muted mt-2 text-sm">Anteil an den Kalorien, über alle geplanten Gerichte</p>
            </>
          ) : (
            <p className="text-muted mt-2">Für diese Woche liegen keine Makro-Angaben vor.</p>
          )}
        </section>
      </div>

      <section className="card p-5 sm:p-6" aria-labelledby="naehrwerte-tage">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="naehrwerte-tage" className="text-lg">
            Pro Tag und Person
          </h2>
          {avgDayKcal !== null ? <p className="text-muted text-sm font-semibold">Ø {whole(avgDayKcal)} kcal pro Tag</p> : null}
        </div>
        <p className="text-muted mb-2 text-sm">
          Die Werte gelten pro Person: je eine Portion von jeder Mahlzeit, die an dem Tag geplant ist.
        </p>

        {/* Decorative for assistive technology: the table below carries the same numbers. */}
        <ul aria-hidden="true">
          {week.map(({ weekday, date, day }) => (
            <li
              key={date}
              className="border-line grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1 border-t py-3 first:border-t-0 sm:grid-cols-[8.5rem_minmax(0,1fr)]"
            >
              <div>
                <div className="font-bold">{weekday}</div>
                <div className="text-muted text-sm">{formatDayMonth(date)}</div>
              </div>
              {day ? (
                <>
                  <div className="flex items-center gap-3">
                    <div className="bg-forest-50 h-5 min-w-0 flex-1 overflow-hidden rounded-full">
                      <div
                        className="bg-forest-700 h-full rounded-full"
                        style={{ width: `${maxKcal > 0 ? Math.max(2, (day.kcal / maxKcal) * 100) : 0}%` }}
                      />
                    </div>
                    <span className="w-[5.5rem] shrink-0 text-right font-bold whitespace-nowrap tabular-nums">{whole(day.kcal)} kcal</span>
                  </div>
                  <p className="text-muted col-span-2 text-sm sm:col-span-1 sm:col-start-2">
                    Eiweiß {whole(day.proteinG)} g · Kohlenhydrate {whole(day.carbsG)} g · Fett {whole(day.fatG)} g
                  </p>
                </>
              ) : (
                <p className="text-muted text-sm">Nichts geplant</p>
              )}
            </li>
          ))}
        </ul>

        <div className="sr-only">
          <table>
            <caption>Nährwerte pro Tag und Person</caption>
            <thead>
              <tr>
                <th scope="col">Tag</th>
                <th scope="col">Kalorien in kcal</th>
                <th scope="col">Eiweiß in Gramm</th>
                <th scope="col">Kohlenhydrate in Gramm</th>
                <th scope="col">Fett in Gramm</th>
              </tr>
            </thead>
            <tbody>
              {week.map(({ weekday, date, day }) => (
                <tr key={date}>
                  <th scope="row">
                    {weekday}, {formatDayMonth(date)}
                  </th>
                  {day ? (
                    <>
                      <td>{whole(day.kcal)}</td>
                      <td>{whole(day.proteinG)}</td>
                      <td>{whole(day.carbsG)}</td>
                      <td>{whole(day.fatG)}</td>
                    </>
                  ) : (
                    <td colSpan={4}>Nichts geplant</td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <Notice tone="info">
        Nährwerte sind Schätzwerte, wenn ein Rezept keine Angaben aus seiner Quelle mitbringt – dann berechnen wir sie aus den Zutaten.
        {estimated > 0 ? ` Das betrifft ${estimated} von ${recipes.length} ${recipes.length === 1 ? 'Gericht' : 'Gerichten'} dieser Woche.` : ''}
        {missing > 0
          ? ` Für ${missing} ${missing === 1 ? 'Gericht' : 'Gerichte'} liegen gar keine Nährwerte vor; ${missing === 1 ? 'es zählt' : 'sie zählen'} in den Tageswerten nicht mit.`
          : ''}
      </Notice>
    </div>
  );
}
