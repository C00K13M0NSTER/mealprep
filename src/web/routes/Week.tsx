import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { addDays, formatDayMonth, todayIso, weekdayIndex, weekStartOf } from '../../shared/dates';
import { SLOTS, STORES, WEEKDAYS, labelOf, type SlotKey } from '../../shared/domain';
import { StoreLogo } from '../components/stores';
import type { PlanDto, PlanEntryDto, SwapAlternativeDto } from '../../shared/types';
import { formatCents } from '../../shared/units';
import { Icon } from '../components/icons';
import { OriginBadge, RecipeCard, RecipeImage } from '../components/recipe';
import {
  Badge,
  Button,
  cx,
  EmptyState,
  Field,
  IconButton,
  Modal,
  Notice,
  PageLoader,
  Spinner,
  Stepper,
  useToast,
} from '../components/ui';
import { api, errorMessage, keys } from '../lib/api';
import { defaultPlanWeek, isWeekStart, WeekNav } from '../lib/week';

/** Delay before plan changes are pushed to Bring!, so quick edits become one sync (CLAUDE.md §8.2). */
const BRING_DEBOUNCE_MS = 30_000;

type PlanResult = { plan: PlanDto };

export function WeekPage() {
  const params = useParams();
  const weekStart = isWeekStart(params.weekStart) ? params.weekStart : weekStartOf(todayIso());
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const toast = useToast();

  const planQuery = useQuery({ queryKey: keys.plan(weekStart), queryFn: () => api.plan(weekStart) });
  const settings = useQuery({ queryKey: keys.settings, queryFn: api.settings });
  const bring = useQuery({ queryKey: keys.bring, queryFn: api.bring });

  const [swapEntry, setSwapEntry] = useState<PlanEntryDto | null>(null);
  const [cookedEntry, setCookedEntry] = useState<PlanEntryDto | null>(null);
  const [addTarget, setAddTarget] = useState<{ date: string; slot: SlotKey } | null>(null);
  const [confirmReplan, setConfirmReplan] = useState(false);
  const [search, setSearch] = useSearchParams();
  const [pickedEntry, setPickedEntry] = useState<string | null>(null);

  // ---- debounced Bring! auto-sync for confirmed plans
  const syncTimer = useRef<number | null>(null);
  const canAutoSync = !!bring.data?.connected && !!bring.data.listUuid && bring.data.autoSync;
  useEffect(
    () => () => {
      if (syncTimer.current !== null) window.clearTimeout(syncTimer.current);
    },
    [weekStart],
  );
  const scheduleBringSync = (plan: PlanDto) => {
    if (plan.status !== 'confirmed' || !canAutoSync) return;
    if (syncTimer.current !== null) window.clearTimeout(syncTimer.current);
    syncTimer.current = window.setTimeout(() => {
      syncTimer.current = null;
      api
        .bringSync(weekStart)
        .then(({ result }) => {
          if (!result.ok) toast(result.message, 'error');
          queryClient.invalidateQueries({ queryKey: keys.bring });
          queryClient.invalidateQueries({ queryKey: keys.shopping(weekStart) });
        })
        .catch(() => undefined);
    }, BRING_DEBOUNCE_MS);
  };

  const applyPlan = (result: PlanResult) => {
    queryClient.setQueryData(keys.plan(weekStart), result);
    queryClient.invalidateQueries({ queryKey: keys.shopping(weekStart) });
    queryClient.invalidateQueries({ queryKey: keys.prep(weekStart) });
    queryClient.invalidateQueries({ queryKey: keys.nutrition(weekStart) });
    scheduleBringSync(result.plan);
  };
  const onError = (error: unknown) => toast(errorMessage(error), 'error');

  const patchEntry = useMutation({
    mutationFn: ({ id, values }: { id: string; values: { locked?: boolean; servings?: number } }) => api.patchEntry(id, values),
    onSuccess: applyPlan,
    onError,
  });
  const removeEntry = useMutation({
    mutationFn: (id: string) => api.removeEntry(id),
    onSuccess: (result) => {
      applyPlan(result);
      toast('Gericht entfernt.');
    },
    onError,
  });
  const clearPlan = useMutation({
    mutationFn: () => api.clearPlan(weekStart),
    onSuccess: (result) => {
      applyPlan(result);
      setConfirmReplan(false);
      toast(result.plan.entries.length ? 'Die Woche ist bis auf gesperrte und gekochte Gerichte leer.' : 'Die Woche ist leer – wählt eure Gerichte.');
    },
    onError,
  });
  const confirm = useMutation({
    mutationFn: () => api.confirmPlan(weekStart),
    onSuccess: ({ plan, bring: bringResult }) => {
      if (plan) queryClient.setQueryData(keys.plan(weekStart), { plan });
      queryClient.invalidateQueries({ queryKey: keys.shopping(weekStart) });
      queryClient.invalidateQueries({ queryKey: keys.bring });
      if (!bringResult) toast('Plan bestätigt. Die Einkaufsliste ist fertig.');
      else if (bringResult.ok) toast(`Plan bestätigt. ${bringResult.message}`);
      else toast(bringResult.message, 'error');
    },
    onError,
  });

  const plan = planQuery.data?.plan ?? null;
  const stateNotices = (location.state as { notices?: string[] } | null)?.notices ?? [];
  const notices = [...new Set([...(plan?.notices ?? []), ...stateNotices])];

  // Opened without a week in the address, the page shows this week, so that today's dish is on it.
  // A week nobody has planned gives way to the week people plan next.
  const unplanned = planQuery.isSuccess && !planQuery.data.plan;
  const redirecting = !isWeekStart(params.weekStart) && unplanned && defaultPlanWeek() !== weekStart;
  useEffect(() => {
    if (redirecting) navigate(`/woche/${defaultPlanWeek()}`, { replace: true });
  }, [redirecting, navigate]);

  const cookDays = settings.data?.cookDays ?? [];
  const slotsOf = (day: number): SlotKey[] => {
    const configured = settings.data?.mealSlots[String(day)];
    return configured && configured.length ? configured : ['dinner'];
  };
  const days: DayInfo[] = Array.from({ length: 7 }, (_, day) => {
    const date = addDays(weekStart, day);
    const entries = (plan?.entries ?? []).filter((e) => e.date === date);
    const openSlots = cookDays.includes(day) ? slotsOf(day).filter((slot) => !entries.some((e) => e.slot === slot)) : [];
    return { day, date, entries, openSlots, cookDay: cookDays.includes(day), severalSlots: slotsOf(day).length > 1 };
  });

  // ---- the day on the left: kept in the address, so coming back from a recipe lands where you left
  const today = todayIso();
  const hasToday = weekStartOf(today) === weekStart;
  // Without a choice: today, or on a day off the next day that has a dish.
  const todayInfo = hasToday ? days.find((d) => d.date === today) : undefined;
  const upcoming = todayInfo && !todayInfo.entries.length && !todayInfo.cookDay ? days.find((d) => d.date > today && d.entries.length) : undefined;
  const selected =
    days.find((d) => d.date === search.get('tag')) ?? upcoming ?? todayInfo ?? days.find((d) => d.entries.length) ?? days[0]!;
  const shownEntry = selected.entries.find((e) => e.id === pickedEntry) ?? mainEntry(selected.entries);
  const nextDish = days.find((d) => d.date > selected.date && d.entries.length);
  const dish = useRef<HTMLDivElement>(null);
  const select = (date: string, entryId: string | null) => {
    setPickedEntry(entryId);
    setSearch({ tag: date }, { replace: true, state: location.state });
    // On phones the dish sits above the week list: bring it back into view.
    if (window.matchMedia('(max-width: 767px)').matches) {
      const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      dish.current?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
    }
  };

  const tool =
    'border-line hover:bg-forest-50 inline-flex min-h-11 items-center gap-1.5 rounded-full border bg-white px-3.5 text-sm font-semibold';
  /** On a phone an unconfirmed week gives its tool row to "Plan bestätigen"; the other tools shrink to icons. */
  const draft = plan?.status === 'draft';

  return (
    <div className="pb-24 md:flex md:min-h-dvh md:flex-col md:pb-16 lg:mx-auto lg:h-[calc(100dvh-3.75rem)] lg:min-h-0 lg:max-w-[94rem] lg:overflow-hidden lg:pb-0">
      <header className="flex flex-wrap items-center gap-2 px-4 py-2.5 sm:px-6">
        <h1 className="sr-only">Wochenplan</h1>
        <WeekNav weekStart={weekStart} onChange={(week) => navigate(`/woche/${week}`)} />
        <div className="flex flex-wrap items-center justify-end gap-2 max-sm:w-full max-sm:flex-nowrap sm:ml-auto">
          {plan ? (
            <>
              <Button size="sm" icon="refresh" className={cx(!draft && 'max-sm:flex-1')} onClick={() => setConfirmReplan(true)}>
                <span className={cx(draft && 'max-sm:sr-only')}>Planen</span>
              </Button>
              <Link to={`/woche/${weekStart}/vorkochen`} className={cx(tool, !draft && 'max-sm:flex-1 max-sm:justify-center')}>
                <Icon name="pot" size={16} /> <span className={cx(draft && 'max-sm:sr-only')}>Vorkochen</span>
              </Link>
              {draft ? (
                <Button
                  variant="dark"
                  size="sm"
                  icon="check"
                  className="max-sm:flex-1"
                  onClick={() => confirm.mutate()}
                  loading={confirm.isPending}
                  disabled={!plan.entries.length}
                >
                  <span className="whitespace-nowrap max-[379px]:hidden">Plan bestätigen</span>
                  <span className="min-[380px]:hidden">Bestätigen</span>
                </Button>
              ) : null}
            </>
          ) : null}
          <Link to={`/einkauf/${weekStart}`} className={tool}>
            <Icon name="cart" size={16} /> <span className={cx(plan && 'max-sm:sr-only')}>Einkaufsliste</span>
            {plan && plan.shoppingCount > 0 ? (
              <span className="bg-forest-100 text-forest-900 rounded-full px-2 py-0.5 text-xs font-bold tabular-nums">
                {plan.shoppingCount}
                <span className="sr-only"> offene Artikel</span>
              </span>
            ) : null}
          </Link>
        </div>
      </header>

      {planQuery.isPending || redirecting ? (
        <PageLoader label="Wochenplan wird geladen …" />
      ) : planQuery.isError ? (
        <div className="px-4 sm:px-6">
          <Notice tone="error">{errorMessage(planQuery.error)}</Notice>
        </div>
      ) : !plan ? (
        <div className="px-4 sm:px-6">
          <EmptyState
            title="Für diese Woche gibt es noch keinen Plan"
            action={
              <div className="flex flex-wrap justify-center gap-3">
                <Button variant="primary" size="lg" icon="sparkle" onClick={() => navigate(`/planen/${weekStart}`)}>
                  Woche planen
                </Button>
                <Button size="lg" icon="plus" onClick={() => setAddTarget({ date: weekStart, slot: 'dinner' })}>
                  Selbst zusammenstellen
                </Button>
              </div>
            }
          >
            Wir mischen eure Favoriten mit neuen Vorschlägen – passend zu Vorlieben, Kochtagen und Budget. Oder ihr wählt jedes
            Gericht selbst aus.
          </EmptyState>
        </div>
      ) : (
        <>
          {notices.length ? (
            <div className="flex flex-col gap-2 px-4 pb-2.5 sm:px-6">
              {notices.map((notice) => (
                <Notice key={notice} tone="warn">
                  {notice}
                </Notice>
              ))}
            </div>
          ) : null}

          <div className="md:grid md:flex-1 md:grid-cols-2 lg:min-h-0 lg:grid-cols-[minmax(0,11fr)_minmax(0,9fr)]">
            <div ref={dish} className="flex min-w-0 scroll-mt-2 flex-col lg:min-h-0">
              {shownEntry ? (
                <DishPanel
                  key={shownEntry.id}
                  day={selected}
                  entry={shownEntry}
                  isToday={selected.date === today}
                  busy={
                    (patchEntry.isPending && patchEntry.variables?.id === shownEntry.id) ||
                    (removeEntry.isPending && removeEntry.variables === shownEntry.id)
                  }
                  onSwap={() => setSwapEntry(shownEntry)}
                  onCooked={() => setCookedEntry(shownEntry)}
                  onLock={() => patchEntry.mutate({ id: shownEntry.id, values: { locked: !shownEntry.locked } })}
                  onServings={(servings) => patchEntry.mutate({ id: shownEntry.id, values: { servings } })}
                  onRemove={() => removeEntry.mutate(shownEntry.id)}
                />
              ) : (
                <EmptyDay
                  day={selected}
                  isToday={selected.date === today}
                  onAdd={(slot) => setAddTarget({ date: selected.date, slot })}
                  next={
                    nextDish
                      ? { label: `Weiter zu ${WEEKDAYS[nextDish.day]}: ${mainEntry(nextDish.entries)?.recipe.title ?? ''}`, open: () => select(nextDish.date, null) }
                      : { label: 'Zur nächsten Woche', open: () => navigate(`/woche/${addDays(weekStart, 7)}`) }
                  }
                />
              )}
            </div>
            <WeekColumn
              plan={plan}
              weekStart={weekStart}
              days={days}
              today={today}
              selectedDate={selected.date}
              shownEntryId={shownEntry?.id ?? null}
              onSelect={select}
              onAdd={(date, slot) => setAddTarget({ date, slot })}
            />
          </div>
        </>
      )}

      <Modal
        open={confirmReplan}
        onClose={() => setConfirmReplan(false)}
        title="Diese Woche planen"
        footer={<Button onClick={() => setConfirmReplan(false)}>Abbrechen</Button>}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <section className="border-line flex flex-col gap-3 rounded-2xl border p-4">
            <h3 className="font-bold">Neu planen lassen</h3>
            <p className="text-muted flex-1 text-sm">Wir wählen die Gerichte der Woche neu aus – passend zu Vorlieben, Kochtagen und Budget.</p>
            <Button variant="primary" icon="refresh" disabled={clearPlan.isPending} onClick={() => navigate(`/planen/${weekStart}`)}>
              Neu planen
            </Button>
          </section>
          <section className="border-line flex flex-col gap-3 rounded-2xl border p-4">
            <h3 className="font-bold">Selbst planen</h3>
            <p className="text-muted flex-1 text-sm">Wir leeren die Woche, und ihr sucht für jeden Tag selbst ein Gericht aus.</p>
            <Button icon="plus" loading={clearPlan.isPending} onClick={() => clearPlan.mutate()}>
              Woche leeren
            </Button>
          </section>
        </div>
        <p className="text-muted mt-3 text-sm">
          In beiden Fällen bleiben gesperrte und bereits gekochte Gerichte erhalten, die Einkaufsliste wird angepasst. Einzelne Gerichte
          ersetzt ihr auch ohne das: beim Gericht auf „Tauschen“ und dann „Selbst aussuchen“.
        </p>
      </Modal>

      {swapEntry ? (
        <SwapModal
          entry={swapEntry}
          onClose={() => setSwapEntry(null)}
          onSwapped={(result) => {
            applyPlan(result);
            setSwapEntry(null);
            toast('Gericht getauscht.');
          }}
          onPickOwn={() => {
            setAddTarget({ date: swapEntry.date, slot: swapEntry.slot });
            setSwapEntry(null);
          }}
        />
      ) : null}
      {cookedEntry ? (
        <CookedModal
          entry={cookedEntry}
          onClose={() => setCookedEntry(null)}
          onDone={(result) => {
            queryClient.setQueryData(keys.plan(weekStart), { plan: result.plan });
            queryClient.invalidateQueries({ queryKey: ['recipes'] });
          }}
        />
      ) : null}
      {addTarget ? (
        <AddDishModal
          weekStart={weekStart}
          initial={addTarget}
          planned={plan?.entries ?? []}
          onClose={() => setAddTarget(null)}
          onAdded={(result) => {
            applyPlan(result);
            setAddTarget(null);
            toast('Gericht eingeplant.');
          }}
        />
      ) : null}
    </div>
  );
}

// ------------------------------------------------------------------ shared bits
interface DayInfo {
  /** 0 = Monday. */
  day: number;
  date: string;
  entries: PlanEntryDto[];
  /** Meals of a cook day that have no dish yet. */
  openSlots: SlotKey[];
  cookDay: boolean;
  severalSlots: boolean;
}

const DAY_ABBR = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'] as const;

/** On a phone and side by side on a low screen (a tablet in landscape) the dish shows the essentials only; the rest waits in the recipe. */
const ROOMY = 'max-md:hidden lg:[@media(max-height:899px)]:hidden';
/** On a very low screen (small laptop, tablet browser with its bars) the picture and the title give way to the facts. */
const LOW_PHOTO = 'lg:[@media(max-height:759px)]:h-[32%]';
const LOW_HIDE = 'lg:[@media(max-height:859px)]:hidden';
const LOW_ONE_LINE = 'lg:[@media(max-height:759px)]:line-clamp-1';
const LOW_HIDE_FACT = 'lg:max-xl:[@media(max-height:759px)]:hidden';
const TITLE_BY_HEIGHT = 'lg:[@media(max-height:759px)]:line-clamp-2 lg:[@media(max-height:759px)]:text-2xl xl:[@media(min-height:860px)]:text-4xl';
/** The week rows shrink on a very low screen, so that all seven days stay in view. */
const LOW_ROW = 'lg:[@media(max-height:759px)]:min-h-14!';
const LOW_THUMB = 'lg:[@media(max-height:759px)]:h-11! lg:[@media(max-height:759px)]:w-16!';

/** The dish a day is known by: the freshly cooked dinner before other meals and before leftovers. */
const mainEntry = (entries: readonly PlanEntryDto[]): PlanEntryDto | null =>
  entries.find((e) => e.slot === 'dinner' && !e.leftoverOf) ?? entries.find((e) => !e.leftoverOf) ?? entries[0] ?? null;

const showsSlot = (day: DayInfo, entry: PlanEntryDto) => day.severalSlots || day.entries.length > 1 || entry.slot !== 'dinner';

const shortDay = (day: DayInfo, today: string) => (day.date === today ? 'Heute' : `${DAY_ABBR[day.day]} ${Number(day.date.slice(8))}.`);

function budgetLeft(stats: PlanDto['stats']): { text: string; over: boolean } {
  const left = stats.budgetCents - stats.totalCostCents;
  return left < 0 ? { text: `${formatCents(-left)} drüber`, over: true } : { text: `${formatCents(left)} übrig`, over: false };
}

// ------------------------------------------------------------------ left: the dish of the chosen day
function Fact({ label, children, className }: { label: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <dt className="text-muted text-sm">{label}</dt>
      <dd className="flex items-center font-bold whitespace-nowrap tabular-nums md:min-h-11 md:text-xl">{children}</dd>
    </div>
  );
}

function DishPanel({
  day,
  entry,
  isToday,
  busy,
  onSwap,
  onCooked,
  onLock,
  onServings,
  onRemove,
}: {
  day: DayInfo;
  entry: PlanEntryDto;
  isToday: boolean;
  busy: boolean;
  onSwap: () => void;
  onCooked: () => void;
  onLock: () => void;
  onServings: (servings: number) => void;
  onRemove: () => void;
}) {
  const { recipe } = entry;
  const isLeftover = !!entry.leftoverOf;
  const pill = 'inline-flex items-center justify-center rounded-full font-semibold transition-colors';
  return (
    <article className="animate-fade-up flex min-w-0 flex-col lg:min-h-0 lg:flex-1" aria-busy={busy || undefined}>
      <Link to={`/rezepte/${recipe.id}`} className={cx('relative block shrink-0 lg:h-[38%] lg:min-h-40', LOW_PHOTO)} tabIndex={-1} aria-hidden="true">
        <RecipeImage recipe={recipe} eager className="aspect-[3/1] w-full md:aspect-[16/9] lg:absolute lg:inset-0 lg:aspect-auto lg:h-full" />
      </Link>

      <div className="flex flex-col gap-3 px-4 pt-3.5 pb-4 sm:px-6 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
        <div>
          <h2 className={cx('text-2xl leading-[1.08] font-extrabold sm:text-3xl', TITLE_BY_HEIGHT)}>
            <Link to={`/rezepte/${recipe.id}`} className="hover:underline">
              {recipe.title}
            </Link>
          </h2>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <p className="text-muted font-semibold">
              {isToday ? 'Heute, ' : ''}
              {WEEKDAYS[day.day]}, {formatDayMonth(day.date)}
              {showsSlot(day, entry) ? ` · ${labelOf(SLOTS, entry.slot)}` : ''}
            </p>
            {isLeftover ? <Badge tone="warn">Reste vom Vortag</Badge> : <OriginBadge recipe={recipe} />}
            {entry.locked ? (
              <Badge tone="dark">
                <Icon name="lock" size={12} /> Gesperrt
              </Badge>
            ) : null}
            {entry.cooked ? (
              <Badge tone="accent">
                <Icon name="check" size={12} strokeWidth={3} /> Gekocht
              </Badge>
            ) : null}
          </div>
        </div>

        <dl className="border-line flex flex-wrap items-start gap-x-3 gap-y-1.5 border-y py-2 md:gap-x-4 xl:gap-x-7">
          <Fact label="Zeit">{recipe.totalMin > 0 ? `${recipe.totalMin} Min` : 'offen'}</Fact>
          <div className="max-md:order-last max-md:flex max-md:basis-full max-md:items-center max-md:justify-between">
            <dt className="text-muted text-sm">Portionen</dt>
            <dd>
              <Stepper
                label={`Portionen für ${recipe.title}`}
                value={entry.servings}
                min={0.5}
                max={24}
                step={0.5}
                format={(v) => v.toLocaleString('de-DE')}
                onChange={onServings}
              />
            </dd>
          </div>
          <Fact label="Preis">ca. {formatCents(entry.costCents)}</Fact>
          {recipe.kcal !== null ? (
            <Fact
              label={
                <>
                  Energie<span className="max-md:sr-only"> je Portion</span>
                </>
              }
            >
              {recipe.nutritionEstimated ? 'ca. ' : ''}
              {Math.round(recipe.kcal)} kcal
            </Fact>
          ) : null}
          {recipe.proteinG !== null ? (
            <Fact label="Eiweiß" className={LOW_HIDE_FACT}>
              {recipe.nutritionEstimated ? 'ca. ' : ''}
              {Math.round(recipe.proteinG)} g
            </Fact>
          ) : null}
        </dl>

        {entry.reason ? (
          <p className="max-w-[65ch] max-md:line-clamp-2">
            <span className="font-semibold">Warum dieses Gericht? </span>
            <span className="text-muted">{entry.reason}</span>
          </p>
        ) : null}
        {recipe.description ? <p className={cx('text-muted line-clamp-3 max-w-[65ch]', ROOMY)}>{recipe.description}</p> : null}
        {recipe.inspiredBy.length && recipe.status === 'suggested' ? (
          <p className={cx('text-muted text-sm', ROOMY)}>Inspiriert von {recipe.inspiredBy.join(', ')}</p>
        ) : null}
      </div>

      <div className="border-line flex flex-wrap items-center gap-1.5 border-t px-4 py-3 sm:gap-2 sm:px-6">
        {entry.cooked ? (
          <Link to={`/rezepte/${recipe.id}`} className={cx(pill, 'border-line hover:bg-forest-50 min-h-11 border bg-white px-3.5 text-sm')}>
            Rezept ansehen
          </Link>
        ) : (
          <>
            <Link
              to={`/rezepte/${recipe.id}/kochen?portionen=${entry.servings}`}
              className={cx(pill, 'bg-accent text-forest-950 hover:bg-accent-strong min-h-12 gap-2 px-4 whitespace-nowrap sm:px-5')}
            >
              <Icon name="play" size={16} />
              {isToday ? (
                <>
                  <span className="max-[379px]:hidden">Jetzt kochen</span>
                  <span className="min-[380px]:hidden">Kochen</span>
                </>
              ) : (
                'Kochen'
              )}
            </Link>
            <Button size="sm" icon="check" onClick={onCooked} disabled={busy}>
              <span className="max-sm:sr-only md:max-lg:sr-only">Gekocht</span>
            </Button>
          </>
        )}
        {!isLeftover ? (
          <>
            <Button size="sm" icon="swap" onClick={onSwap} disabled={busy || entry.cooked}>
              <span className="max-sm:sr-only md:max-lg:sr-only">Tauschen</span>
            </Button>
            <Button size="sm" icon={entry.locked ? 'unlock' : 'lock'} onClick={onLock} disabled={busy} aria-pressed={entry.locked}>
              <span className="max-sm:sr-only md:max-lg:sr-only">{entry.locked ? 'Entsperren' : 'Sperren'}</span>
            </Button>
          </>
        ) : null}
        <span className="ml-auto flex items-center gap-1">
          {busy ? <Spinner size={18} /> : null}
          <IconButton icon="trash" label={`${recipe.title} entfernen`} onClick={onRemove} disabled={busy} />
        </span>
      </div>
    </article>
  );
}

function EmptyDay({
  day,
  isToday,
  onAdd,
  next,
}: {
  day: DayInfo;
  isToday: boolean;
  onAdd: (slot: SlotKey) => void;
  /** Where to go from a day without a dish: the next planned dish, or the week after. */
  next: { label: string; open: () => void };
}) {
  const slots: SlotKey[] = day.openSlots.length ? day.openSlots : ['dinner'];
  const name = isToday ? 'heute' : WEEKDAYS[day.day];
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center lg:min-h-0 lg:flex-1">
      <h2 className="text-2xl font-extrabold sm:text-3xl">
        {day.cookDay ? `Für ${name} ist noch nichts geplant` : isToday ? 'Heute ist kein Kochtag' : `${name} ist kein Kochtag`}
      </h2>
      <p className="text-muted max-w-md">
        {day.cookDay ? 'Sucht ein Gericht aus eurer Sammlung aus.' : 'Ihr könnt trotzdem ein Gericht einplanen.'}
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        {slots.map((slot, index) => (
          <Button key={slot} variant={index === 0 && day.cookDay ? 'primary' : 'secondary'} icon="plus" onClick={() => onAdd(slot)}>
            {labelOf(SLOTS, slot)} hinzufügen
          </Button>
        ))}
      </div>
      <button
        type="button"
        onClick={next.open}
        className="text-forest-800 hover:bg-forest-50 mt-2 inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full px-4 font-semibold"
      >
        <span className="truncate">{next.label}</span>
        <Icon name="chevronRight" size={18} className="shrink-0" />
      </button>
    </div>
  );
}

// ------------------------------------------------------------------ right: all seven days
function WeekColumn({
  plan,
  weekStart,
  days,
  today,
  selectedDate,
  shownEntryId,
  onSelect,
  onAdd,
}: {
  plan: PlanDto;
  weekStart: string;
  days: DayInfo[];
  today: string;
  selectedDate: string;
  shownEntryId: string | null;
  onSelect: (date: string, entryId: string | null) => void;
  onAdd: (date: string, slot: SlotKey) => void;
}) {
  const { stats } = plan;
  const budget = budgetLeft(stats);
  const store = STORES.find((s) => s.key === plan.mainStore);
  const row = (active: boolean) =>
    cx('w-full rounded-xl px-2 text-left transition-colors', active ? 'bg-forest-900 text-white' : 'hover:bg-forest-100');
  return (
    <aside aria-label="Die Woche" className="bg-forest-50 @container flex flex-col px-2 pt-2 pb-3 sm:px-4 lg:min-h-0">
      <div className="flex items-center justify-between gap-2 pb-1 pl-2">
        <h2 className="text-2xl font-extrabold">Die Woche</h2>
        <IconButton icon="plus" label="Gericht hinzufügen" onClick={() => onAdd(selectedDate, 'dinner')} />
      </div>
      <ol className="flex flex-col gap-0.5 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
        {days.map((day) => (
          <li key={day.date} className="flex flex-col gap-0.5">
            {day.entries.map((entry) => {
              const active = entry.id === shownEntryId;
              const { recipe } = entry;
              return (
                <button
                  key={entry.id}
                  type="button"
                  aria-current={active ? 'true' : undefined}
                  onClick={() => onSelect(day.date, entry.id)}
                  className={cx(row(active), 'grid min-h-20 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3.5 py-1', LOW_ROW)}
                >
                  <RecipeImage recipe={recipe} eager className={cx('h-16 w-22 rounded-xl @lg:h-[4.5rem] @lg:w-26', LOW_THUMB)} />
                  <span className="min-w-0">
                    <span className={cx('block truncate text-sm font-semibold tabular-nums md:max-lg:whitespace-normal', active ? 'text-forest-100' : 'text-muted')}>
                      {shortDay(day, today)}
                      {showsSlot(day, entry) ? ` · ${labelOf(SLOTS, entry.slot)}` : ''}
                      {entry.leftoverOf ? ' · Reste' : ''}
                      {recipe.totalMin > 0 ? ` · ${recipe.totalMin} Min` : ''} · <span className="whitespace-nowrap">ca. {formatCents(entry.costCents)}</span>
                    </span>
                    <span className={cx('line-clamp-2 leading-snug font-bold @md:text-lg', LOW_ONE_LINE)}>{recipe.title}</span>
                  </span>
                  <span className={active ? 'text-forest-100' : 'text-muted'}>
                    {entry.cooked ? (
                      <Icon name="check" size={18} strokeWidth={2.5} aria-label="gekocht" />
                    ) : entry.locked ? (
                      <Icon name="lock" size={16} aria-label="gesperrt" />
                    ) : null}
                  </span>
                </button>
              );
            })}
            {day.openSlots.map((slot) => (
              <button
                key={slot}
                type="button"
                onClick={() => onAdd(day.date, slot)}
                className={cx(row(false), 'text-forest-800 flex min-h-12 items-center gap-2 font-semibold')}
              >
                <Icon name="plus" size={18} />
                <span className="truncate">
                  {shortDay(day, today)} · {labelOf(SLOTS, slot)} hinzufügen
                </span>
              </button>
            ))}
            {!day.entries.length && !day.openSlots.length ? (
              <button
                type="button"
                aria-current={day.date === selectedDate ? 'true' : undefined}
                onClick={() => onSelect(day.date, null)}
                className={cx(
                  row(day.date === selectedDate),
                  'min-h-11 font-semibold',
                  day.date === selectedDate ? '' : 'text-muted',
                )}
              >
                {shortDay(day, today)} · kein Kochtag
              </button>
            ) : null}
          </li>
        ))}
      </ol>

      <div className="shrink-0 pt-2">
        <div className="border-forest-200 grid grid-cols-2 gap-x-4 gap-y-2.5 border-t px-2 pt-2.5 @lg:grid-cols-4">
          <div>
            <h3 className="section-title">Budget</h3>
            <p className={cx('text-lg leading-tight font-bold tabular-nums', budget.over && 'text-danger')}>{budget.text}</p>
            <div
              className="bg-forest-200 my-1.5 h-1.5 overflow-hidden rounded-full"
              role="img"
              aria-label={`${stats.budgetPct} Prozent des Budgets verplant`}
            >
              <div
                className={cx('h-full rounded-full', budget.over ? 'bg-danger' : 'bg-forest-700')}
                style={{ width: `${Math.min(100, stats.budgetPct)}%` }}
              />
            </div>
            <p className="text-muted text-sm tabular-nums">
              ca. {formatCents(stats.totalCostCents)} von {formatCents(stats.budgetCents)}
            </p>
          </div>

          <Link to={`/woche/${weekStart}/naehrwerte`} className="hover:bg-forest-100 -m-1.5 block rounded-xl p-1.5" aria-label="Nährwerte der Woche ansehen">
            <h3 className="section-title">Nährwerte</h3>
            {stats.avgKcal !== null ? (
              <>
                <p className="text-lg leading-tight font-bold tabular-nums">Ø {stats.avgKcal} kcal</p>
                <p className="text-muted mt-1 text-sm tabular-nums">
                  je Portion: <span className="whitespace-nowrap">Eiweiß {stats.proteinPct} %,</span>{' '}
                  <span className="whitespace-nowrap">KH {stats.carbsPct} %,</span>{' '}
                  <span className="whitespace-nowrap">Fett {stats.fatPct} %</span>
                </p>
              </>
            ) : (
              <p className="text-muted">Noch keine Angaben</p>
            )}
          </Link>

          <div className={LOW_HIDE}>
            <h3 className="section-title">Supermarkt</h3>
            {store ? (
              <div className="mt-1 flex items-center gap-2">
                <StoreLogo store={store.key} className="h-8 w-12 shrink-0" />
                {plan.mainStoreBranch ? (
                  <p className="min-w-0 text-sm leading-tight">
                    <span className="block truncate font-bold">{plan.mainStoreBranch.name}</span>
                    <span className="text-muted block truncate">{plan.mainStoreBranch.street || plan.mainStoreBranch.city}</span>
                  </p>
                ) : null}
              </div>
            ) : (
              <Link to="/profil" className="text-forest-800 font-semibold underline underline-offset-2">
                Markt wählen
              </Link>
            )}
          </div>

          <div className={LOW_HIDE}>
            <h3 className="section-title">Plan</h3>
            <p className="inline-flex items-center gap-1.5 text-lg leading-tight font-bold">
              {plan.status === 'confirmed' ? (
                <>
                  <Icon name="check" size={18} strokeWidth={3} /> bestätigt
                </>
              ) : (
                'Entwurf'
              )}
            </p>
            <p className="text-muted mt-1 text-sm">
              {stats.favorites} Favorit{stats.favorites === 1 ? '' : 'en'} · {stats.suggestions} neu
            </p>
          </div>
        </div>
      </div>
    </aside>
  );
}

// ------------------------------------------------------------------ "Tauschen"
function SwapModal({
  entry,
  onClose,
  onSwapped,
  onPickOwn,
}: {
  entry: PlanEntryDto;
  onClose: () => void;
  onSwapped: (result: PlanResult) => void;
  /** Leave the suggestions and choose from all recipes instead. */
  onPickOwn: () => void;
}) {
  const [wish, setWish] = useState('');
  const [usedWish, setUsedWish] = useState<string | undefined>(undefined);
  const alternatives = useMutation({ mutationFn: (text?: string) => api.alternatives(entry.id, text) });
  const swap = useMutation({
    mutationFn: (alt: SwapAlternativeDto) => api.swap(entry.id, { recipeId: alt.recipe.id, reason: alt.reason, wish: usedWish ?? null }),
    onSuccess: onSwapped,
  });
  const { mutate: load } = alternatives;
  const loaded = useRef(false);

  useEffect(() => {
    if (loaded.current) return;
    loaded.current = true;
    load(undefined);
  }, [load]);

  return (
    <Modal open onClose={onClose} title={`„${entry.recipe.title}“ tauschen`} wide>
      <form
        className="mb-4 flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const text = wish.trim() || undefined;
          setUsedWish(text);
          load(text);
        }}
      >
        <Field label="Worauf habt ihr Lust? (optional)" className="min-w-52 flex-1">
          {(props) => (
            <input
              {...props}
              className="input"
              maxLength={200}
              placeholder="z. B. lieber was mit Lachs"
              value={wish}
              onChange={(event) => setWish(event.target.value)}
            />
          )}
        </Field>
        <Button type="submit" variant="dark" icon="sparkle" loading={alternatives.isPending}>
          Vorschläge anpassen
        </Button>
        <Button icon="book" onClick={onPickOwn}>
          Selbst aussuchen
        </Button>
      </form>

      <div aria-live="polite">
        {alternatives.isPending ? (
          <PageLoader label={usedWish ? 'Wir denken uns etwas Passendes aus …' : 'Wir suchen Alternativen …'} />
        ) : alternatives.isError ? (
          <Notice tone="error">{errorMessage(alternatives.error)}</Notice>
        ) : alternatives.data && alternatives.data.alternatives.length === 0 ? (
          <Notice tone="warn">
            Für eure Vorlieben gibt es gerade keine weiteren passenden Gerichte. Importiert mehr Favoriten oder lockert
            die Filter.
          </Notice>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-3">
            {alternatives.data?.alternatives.map((alt) => (
              <li key={alt.recipe.id}>
                <RecipeCard
                  recipe={alt.recipe}
                  compact
                  footer={
                    <div className="flex flex-col gap-2">
                      <p className="text-forest-800 line-clamp-4 min-h-20 text-sm">{alt.reason}</p>
                      <p className="text-muted text-sm">ca. {formatCents(alt.costCents)} in dieser Woche</p>
                      <Button
                        variant="primary"
                        size="sm"
                        block
                        onClick={() => swap.mutate(alt)}
                        loading={swap.isPending && swap.variables?.recipe.id === alt.recipe.id}
                        disabled={swap.isPending}
                      >
                        Auswählen
                      </Button>
                    </div>
                  }
                />
              </li>
            ))}
          </ul>
        )}
        {swap.isError ? (
          <div className="mt-3">
            <Notice tone="error">{errorMessage(swap.error)}</Notice>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ "Gekocht" + rating
function CookedModal({
  entry,
  onClose,
  onDone,
}: {
  entry: PlanEntryDto;
  onClose: () => void;
  onDone: (result: { plan: PlanDto; offerAdopt: boolean }) => void;
}) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [offerAdopt, setOfferAdopt] = useState(false);
  const cooked = useMutation({
    mutationFn: (rating: 1 | -1 | null) => api.cooked(entry.id, { rating }),
    onSuccess: (result) => {
      onDone(result);
      if (result.offerAdopt) setOfferAdopt(true);
      else {
        toast('Als gekocht markiert. Danke für die Bewertung!');
        onClose();
      }
    },
  });
  const adopt = useMutation({
    mutationFn: () => api.adoptSuggestion(entry.recipe.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['recipes'] });
      queryClient.invalidateQueries({ queryKey: ['plan'] });
      toast('In eure Favoriten übernommen.');
      onClose();
    },
  });

  if (offerAdopt) {
    return (
      <Modal
        open
        onClose={onClose}
        title="In Favoriten übernehmen?"
        footer={
          <>
            <Button onClick={onClose}>Nein danke</Button>
            <Button variant="primary" icon="star" onClick={() => adopt.mutate()} loading={adopt.isPending}>
              In Favoriten übernehmen
            </Button>
          </>
        }
      >
        <p>
          „{entry.recipe.title}“ war ein neuer Vorschlag und hat euch geschmeckt. Sollen wir das Gericht dauerhaft in
          eure Sammlung aufnehmen?
        </p>
        {adopt.isError ? (
          <div className="mt-3">
            <Notice tone="error">{errorMessage(adopt.error)}</Notice>
          </div>
        ) : null}
      </Modal>
    );
  }

  const choice = 'flex min-h-24 flex-1 flex-col items-center justify-center gap-1 rounded-3xl border-2 border-line bg-white font-bold hover:border-forest-700 hover:bg-forest-50 disabled:opacity-50';
  return (
    <Modal open onClose={onClose} title="Wie hat es geschmeckt?">
      <p className="text-muted mb-4">„{entry.recipe.title}“ – eure Bewertung fließt in die nächsten Wochenpläne ein.</p>
      <div className="flex gap-3">
        <button type="button" className={choice} disabled={cooked.isPending} onClick={() => cooked.mutate(1)}>
          <Icon name="thumbUp" size={30} />
          Lecker
        </button>
        <button type="button" className={choice} disabled={cooked.isPending} onClick={() => cooked.mutate(-1)}>
          <Icon name="thumbDown" size={30} />
          Nicht nochmal
        </button>
      </div>
      <Button variant="ghost" block className="mt-3" disabled={cooked.isPending} onClick={() => cooked.mutate(null)}>
        Nur als gekocht markieren
      </Button>
      {cooked.isError ? (
        <div className="mt-3">
          <Notice tone="error">{errorMessage(cooked.error)}</Notice>
        </div>
      ) : null}
    </Modal>
  );
}

// ------------------------------------------------------------------ add a dish by hand
function AddDishModal({
  weekStart,
  initial,
  planned,
  onClose,
  onAdded,
}: {
  weekStart: string;
  initial: { date: string; slot: SlotKey };
  /** What the week holds already: a pick for a taken day and meal replaces that dish. */
  planned: readonly PlanEntryDto[];
  onClose: () => void;
  onAdded: (result: PlanResult) => void;
}) {
  const [date, setDate] = useState(initial.date);
  const [slot, setSlot] = useState<SlotKey>(initial.slot);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const recipes = useQuery({ queryKey: keys.recipes({ q: query }), queryFn: () => api.recipes({ q: query || undefined }) });
  const add = useMutation({
    mutationFn: (recipeId: string) => api.addEntry(weekStart, { date, slot, recipeId }),
    onSuccess: onAdded,
  });

  const replaced = planned.find((entry) => entry.date === date && entry.slot === slot);

  return (
    <Modal open onClose={onClose} title={replaced ? 'Gericht ersetzen' : 'Gericht hinzufügen'} wide>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Field label="Tag">
          {(props) => (
            <select {...props} className="input" value={date} onChange={(event) => setDate(event.target.value)}>
              {Array.from({ length: 7 }, (_, day) => addDays(weekStart, day)).map((value) => (
                <option key={value} value={value}>
                  {WEEKDAYS[weekdayIndex(value)]}, {formatDayMonth(value)}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Mahlzeit">
          {(props) => (
            <select {...props} className="input" value={slot} onChange={(event) => setSlot(event.target.value as SlotKey)}>
              {SLOTS.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Rezept suchen">
          {(props) => (
            <input
              {...props}
              className="input"
              type="search"
              placeholder="Titel oder Zutat"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          )}
        </Field>
      </div>
      {replaced ? (
        <div className="mb-3">
          <Notice>
            Ersetzt „{replaced.recipe.title}“{replaced.locked ? ' – die Sperre bleibt bestehen' : ''}.
          </Notice>
        </div>
      ) : null}
      {add.isError ? (
        <div className="mb-3">
          <Notice tone="error">{errorMessage(add.error)}</Notice>
        </div>
      ) : null}
      {recipes.isPending ? (
        <PageLoader />
      ) : recipes.isError ? (
        <Notice tone="error">{errorMessage(recipes.error)}</Notice>
      ) : recipes.data.length === 0 ? (
        <Notice tone="info">Keine passenden Rezepte gefunden.</Notice>
      ) : (
        <ul className="divide-line border-line max-h-[50dvh] divide-y overflow-y-auto rounded-2xl border">
          {recipes.data.slice(0, 40).map((recipe) => (
            <li key={recipe.id}>
              <button
                type="button"
                className="hover:bg-forest-50 flex min-h-16 w-full items-center gap-3 px-3 py-2 text-left disabled:opacity-50"
                disabled={add.isPending}
                onClick={() => add.mutate(recipe.id)}
              >
                <RecipeImage recipe={recipe} className="h-12 w-16 shrink-0 rounded-xl" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{recipe.title}</span>
                  <span className="text-muted text-sm">
                    {recipe.status === 'suggested' ? 'Neu für euch' : 'Aus eurer Sammlung'} · {recipe.totalMin} Min
                  </span>
                </span>
                <Icon name="plus" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
