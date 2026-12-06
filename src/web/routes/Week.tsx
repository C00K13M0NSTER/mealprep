import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { addDays, formatDayMonth, weekdayIndex } from '../../shared/dates';
import { SLOTS, STORES, WEEKDAYS, labelOf, type SlotKey } from '../../shared/domain';
import { StoreLogo } from '../components/stores';
import type { PlanDto, PlanEntryDto, SwapAlternativeDto } from '../../shared/types';
import { formatCents } from '../../shared/units';
import { Icon } from '../components/icons';
import { OriginBadge, RecipeCard, RecipeImage, RecipeMeta } from '../components/recipe';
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
  ProgressRing,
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
  const weekStart = isWeekStart(params.weekStart) ? params.weekStart : defaultPlanWeek();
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

  // Days to show: configured cook days plus any day that already has a dish.
  const cookDays = settings.data?.cookDays ?? [];
  const slotsOf = (day: number): SlotKey[] => {
    const configured = settings.data?.mealSlots[String(day)];
    return configured && configured.length ? configured : ['dinner'];
  };
  const days = Array.from({ length: 7 }, (_, day) => {
    const date = addDays(weekStart, day);
    const entries = (plan?.entries ?? []).filter((e) => e.date === date);
    const openSlots = cookDays.includes(day) ? slotsOf(day).filter((slot) => !entries.some((e) => e.slot === slot)) : [];
    return { day, date, entries, openSlots };
  }).filter((d) => d.entries.length || d.openSlots.length);

  return (
    <div className="page">
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1 className="sr-only">Wochenplan</h1>
        <WeekNav weekStart={weekStart} onChange={(week) => navigate(`/woche/${week}`)} />
        <div className="flex flex-wrap items-center gap-2">
          {plan ? (
            <>
              <Button size="sm" icon="refresh" onClick={() => setConfirmReplan(true)}>
                Planen
              </Button>
              <Link
                to={`/woche/${weekStart}/vorkochen`}
                className="border-line hover:bg-forest-50 inline-flex min-h-11 items-center gap-1.5 rounded-full border bg-white px-3.5 text-sm font-semibold"
              >
                <Icon name="pot" size={16} /> Vorkochen
              </Link>
            </>
          ) : null}
          <Link
            to={`/einkauf/${weekStart}`}
            className="bg-forest-900 hover:bg-forest-800 inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold text-white"
          >
            <Icon name="cart" size={16} /> Einkaufsliste
            {plan && plan.shoppingCount > 0 ? (
              <span className="bg-accent text-forest-950 rounded-full px-2 py-0.5 text-xs font-bold">
                {plan.shoppingCount}
                <span className="sr-only"> offene Artikel</span>
              </span>
            ) : null}
          </Link>
        </div>
      </header>

      {planQuery.isPending ? (
        <PageLoader label="Wochenplan wird geladen …" />
      ) : planQuery.isError ? (
        <Notice tone="error">{errorMessage(planQuery.error)}</Notice>
      ) : !plan ? (
        <EmptyState
          emoji="🗓️"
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
          Wir mischen eure Favoriten mit neuen Vorschlägen – passend zu Vorlieben, Kochtagen und Budget. Oder ihr wählt jedes Gericht
          selbst aus.
        </EmptyState>
      ) : (
        <>
          <StatsBar plan={plan} weekStart={weekStart} onConfirm={() => confirm.mutate()} confirming={confirm.isPending} />

          {notices.length ? (
            <div className="mb-5 flex flex-col gap-2">
              {notices.map((notice) => (
                <Notice key={notice} tone="warn">
                  {notice}
                </Notice>
              ))}
            </div>
          ) : null}

          <ol className="flex flex-col gap-5">
            {days.map(({ day, date, entries, openSlots }) => (
              <li key={date} className="grid gap-3 md:grid-cols-[7rem_1fr]">
                <div className="flex items-baseline gap-2 md:flex-col md:gap-0 md:pt-3">
                  <h2 className="text-lg">{WEEKDAYS[day]}</h2>
                  <span className="text-muted text-sm">{formatDayMonth(date)}</span>
                </div>
                <div className="flex flex-col gap-3">
                  {entries.map((entry) => (
                    <EntryCard
                      key={entry.id}
                      entry={entry}
                      showSlot={slotsOf(day).length > 1 || entry.slot !== 'dinner'}
                      busy={
                        (patchEntry.isPending && patchEntry.variables?.id === entry.id) ||
                        (removeEntry.isPending && removeEntry.variables === entry.id)
                      }
                      onSwap={() => setSwapEntry(entry)}
                      onCooked={() => setCookedEntry(entry)}
                      onLock={() => patchEntry.mutate({ id: entry.id, values: { locked: !entry.locked } })}
                      onServings={(servings) => patchEntry.mutate({ id: entry.id, values: { servings } })}
                      onRemove={() => removeEntry.mutate(entry.id)}
                    />
                  ))}
                  {openSlots.map((slot) => (
                    <button
                      key={slot}
                      type="button"
                      onClick={() => setAddTarget({ date, slot })}
                      className="border-forest-200 text-forest-800 hover:bg-forest-50 flex min-h-16 items-center justify-center gap-2 rounded-(--radius-card) border-2 border-dashed font-semibold"
                    >
                      <Icon name="plus" /> {labelOf(SLOTS, slot)} hinzufügen
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ol>

          <div className="mt-6 flex justify-center">
            <Button icon="plus" onClick={() => setAddTarget({ date: weekStart, slot: 'dinner' })}>
              Gericht an einem anderen Tag hinzufügen
            </Button>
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
          ersetzt ihr auch ohne das: an der Karte auf „Tauschen“ und dann „Selbst aussuchen“.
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

// ------------------------------------------------------------------ key figures
function StatsBar({
  plan,
  weekStart,
  onConfirm,
  confirming,
}: {
  plan: PlanDto;
  weekStart: string;
  onConfirm: () => void;
  confirming: boolean;
}) {
  const { stats } = plan;
  const store = STORES.find((s) => s.key === plan.mainStore);
  const over = stats.totalCostCents > stats.budgetCents;
  return (
    <section aria-label="Kennzahlen der Woche" className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <div className="card flex items-center justify-between gap-3 p-4">
        <div>
          <h2 className="section-title">Budget</h2>
          <p className="mt-1 text-xl font-extrabold tabular-nums">
            <span className={cx(over && 'text-danger')}>ca. {formatCents(stats.totalCostCents)}</span>
            <span className="text-muted text-base font-semibold"> / {formatCents(stats.budgetCents)}</span>
          </p>
          <p className="text-muted text-sm">{over ? 'Über dem Budget' : `${stats.budgetPct} % verplant`}</p>
        </div>
        <ProgressRing percent={stats.budgetPct} label={`${stats.budgetPct} Prozent des Budgets verplant`} />
      </div>

      <Link to={`/woche/${weekStart}/naehrwerte`} className="card hover:bg-forest-50 block p-4" aria-label="Nährwerte der Woche ansehen">
        <h2 className="section-title">Nährwerte</h2>
        {stats.avgKcal !== null ? (
          <>
            <p className="mt-1 text-xl font-extrabold tabular-nums">
              Ø {stats.avgKcal} kcal <span className="text-muted text-base font-semibold">pro Portion</span>
            </p>
            <p className="text-muted text-sm">
              Eiweiß {stats.proteinPct} % · Kohlenhydrate {stats.carbsPct} % · Fett {stats.fatPct} %
            </p>
          </>
        ) : (
          <p className="text-muted mt-1">Noch keine Angaben</p>
        )}
      </Link>

      <div className="card flex items-center justify-between gap-3 p-4">
        <div>
          <h2 className="section-title">Supermarkt</h2>
          {store ? (
            <div className="mt-2 flex items-center gap-3">
              <StoreLogo store={store.key} className="h-10 w-16 shrink-0" />
              {plan.mainStoreBranch ? (
                <p className="min-w-0 text-sm leading-tight">
                  <span className="block truncate font-bold">{plan.mainStoreBranch.name}</span>
                  <span className="text-muted block truncate">{plan.mainStoreBranch.street || plan.mainStoreBranch.city}</span>
                </p>
              ) : null}
            </div>
          ) : (
            <Link to="/profil" className="text-forest-800 mt-1 inline-block font-semibold underline underline-offset-2">
              Markt wählen
            </Link>
          )}
        </div>
        <p className="text-muted text-right text-sm">
          {stats.favorites} Favorit{stats.favorites === 1 ? '' : 'en'}
          <br />
          {stats.suggestions} neu
        </p>
      </div>

      <div className="card flex flex-col justify-center gap-2 p-4">
        <h2 className="section-title">Status</h2>
        {plan.status === 'confirmed' ? (
          <p className="inline-flex items-center gap-2 font-bold">
            <span className="bg-accent text-forest-950 inline-flex h-7 w-7 items-center justify-center rounded-full">
              <Icon name="check" size={16} strokeWidth={3} />
            </span>
            Plan bestätigt
          </p>
        ) : (
          <Button variant="primary" icon="check" onClick={onConfirm} loading={confirming} disabled={!plan.entries.length}>
            Plan bestätigen
          </Button>
        )}
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ one planned dish
function EntryCard({
  entry,
  showSlot,
  busy,
  onSwap,
  onCooked,
  onLock,
  onServings,
  onRemove,
}: {
  entry: PlanEntryDto;
  showSlot: boolean;
  busy: boolean;
  onSwap: () => void;
  onCooked: () => void;
  onLock: () => void;
  onServings: (servings: number) => void;
  onRemove: () => void;
}) {
  const { recipe } = entry;
  const isLeftover = !!entry.leftoverOf;
  return (
    <article className={cx('card relative flex flex-col overflow-hidden sm:flex-row', entry.cooked && 'opacity-80')} aria-busy={busy || undefined}>
      <Link to={`/rezepte/${recipe.id}`} className="shrink-0 sm:w-52 lg:w-60" tabIndex={-1} aria-hidden="true">
        <RecipeImage recipe={recipe} className="aspect-[16/9] h-full w-full sm:aspect-auto sm:min-h-44" />
      </Link>
      <div className="flex min-w-0 flex-1 flex-col gap-2 p-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {showSlot ? <Badge tone="dark">{labelOf(SLOTS, entry.slot)}</Badge> : null}
          {isLeftover ? <Badge tone="warn">Reste vom Vortag</Badge> : <OriginBadge recipe={recipe} />}
          {recipe.tags.slice(0, 3).map((tag) => (
            <Badge key={tag}>{tag}</Badge>
          ))}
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
        <h3 className="text-xl leading-snug">
          <Link to={`/rezepte/${recipe.id}`} className="hover:underline">
            {recipe.title}
          </Link>
        </h3>
        {recipe.description ? <p className="text-muted line-clamp-2">{recipe.description}</p> : null}
        <RecipeMeta recipe={recipe} servings={entry.servings} costCents={entry.costCents} />
        {entry.reason ? (
          <p className="text-forest-800 text-sm">
            <span aria-hidden="true">💡 </span>
            <span className="sr-only">Warum dieses Gericht: </span>
            {entry.reason}
          </p>
        ) : null}
        {recipe.inspiredBy.length && recipe.status === 'suggested' ? (
          <p className="text-muted text-sm">Inspiriert von {recipe.inspiredBy.join(', ')}</p>
        ) : null}

        <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">
          {!isLeftover ? (
            <>
              <Button size="sm" icon="swap" onClick={onSwap} disabled={busy || entry.cooked}>
                Tauschen
              </Button>
              <Button size="sm" icon={entry.locked ? 'unlock' : 'lock'} onClick={onLock} disabled={busy} aria-pressed={entry.locked}>
                {entry.locked ? 'Entsperren' : 'Sperren'}
              </Button>
            </>
          ) : null}
          {!entry.cooked ? (
            <Button size="sm" icon="check" onClick={onCooked} disabled={busy}>
              Gekocht
            </Button>
          ) : null}
          <div className="ml-auto flex items-center gap-2">
            <Stepper
              label={`Portionen für ${recipe.title}`}
              value={entry.servings}
              min={0.5}
              max={24}
              step={0.5}
              format={(v) => v.toLocaleString('de-DE')}
              onChange={onServings}
            />
            <IconButton icon="trash" label={`${recipe.title} entfernen`} onClick={onRemove} disabled={busy} />
          </div>
        </div>
      </div>
      {busy ? (
        <div className="absolute top-3 right-3 rounded-full bg-white/90 p-1.5">
          <Spinner size={18} />
        </div>
      ) : null}
    </article>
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
    <Modal open onClose={onClose} title={`„${entry.recipe.title}" tauschen`} wide>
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
                  footer={
                    <div className="flex flex-col gap-2">
                      <p className="text-forest-800 text-sm">{alt.reason}</p>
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
          „{entry.recipe.title}" war ein neuer Vorschlag und hat euch geschmeckt. Sollen wir das Gericht dauerhaft in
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
      <p className="text-muted mb-4">„{entry.recipe.title}" – eure Bewertung fließt in die nächsten Wochenpläne ein.</p>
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
