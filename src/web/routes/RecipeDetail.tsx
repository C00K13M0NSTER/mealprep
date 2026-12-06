import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { addDays, formatDayMonth, todayIso, weekStartOf, weekdayIndex } from '../../shared/dates';
import { EQUIPMENT, SLOTS, SOURCES, WEEKDAYS, labelOf, type SlotKey } from '../../shared/domain';
import type { RecipeDetailDto, RecipeIngredientDto } from '../../shared/types';
import { formatAmount, formatCents } from '../../shared/units';
import { Icon, type IconName } from '../components/icons';
import { OriginBadge, RecipeImage, RecipeMeta } from '../components/recipe';
import { Badge, Button, Chip, Modal, Notice, PageLoader, Section, Stepper, cx, useToast } from '../components/ui';
import { api, errorMessage, keys } from '../lib/api';
import { WeekNav, defaultPlanWeek } from '../lib/week';

const LINK_VARIANTS = {
  primary: 'bg-accent text-forest-950 hover:bg-accent-strong',
  dark: 'bg-forest-900 text-white hover:bg-forest-800',
  secondary: 'border-line text-ink border bg-white hover:bg-forest-50',
};

/** A link that looks like `Button` (navigation should stay a real link). */
function ButtonLink({
  to,
  variant = 'secondary',
  icon,
  children,
}: {
  to: string;
  variant?: keyof typeof LINK_VARIANTS;
  icon?: IconName;
  children: ReactNode;
}) {
  return (
    <Link
      to={to}
      className={cx(
        'inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-5 font-semibold transition-colors',
        LINK_VARIANTS[variant],
      )}
    >
      {icon ? <Icon name={icon} size={18} /> : null}
      {children}
    </Link>
  );
}

const formatServings = (value: number) => value.toLocaleString('de-DE');

const scaledAmount = (ingredient: RecipeIngredientDto, factor: number) =>
  formatAmount(ingredient.qty === null ? null : ingredient.qty * factor, ingredient.unit);

function formatTimer(seconds: number): string {
  if (seconds < 60) return `${seconds} Sek`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} Min`;
  const rest = minutes % 60;
  return rest ? `${Math.floor(minutes / 60)} Std ${rest} Min` : `${Math.floor(minutes / 60)} Std`;
}

function ratingSummary(rating: number | null): { icon: IconName; text: string } | null {
  if (rating === null) return null;
  if (rating > 0.33) return { icon: 'thumbUp', text: 'kam gut an' };
  if (rating < -0.33) return { icon: 'thumbDown', text: 'kam nicht so gut an' };
  return { icon: 'thumbUp', text: 'gemischte Bewertungen' };
}

export function RecipeDetailPage() {
  const { id = '' } = useParams();
  const recipe = useQuery({ queryKey: keys.recipe(id), queryFn: () => api.recipe(id) });

  if (recipe.data) return <RecipeDetailView key={recipe.data.id} recipe={recipe.data} />;
  return (
    <div className="page">
      {recipe.isPending ? (
        <PageLoader label="Rezept wird geladen …" />
      ) : (
        <Notice tone="error" action={<ButtonLink to="/rezepte">Zu den Rezepten</ButtonLink>}>
          {errorMessage(recipe.error)}
        </Notice>
      )}
    </div>
  );
}

function RecipeDetailView({ recipe }: { recipe: RecipeDetailDto }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [servings, setServings] = useState(recipe.servings);
  const [planOpen, setPlanOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const invalidateRecipe = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: keys.recipe(recipe.id) }),
      queryClient.invalidateQueries({ queryKey: ['recipes'] }),
      queryClient.invalidateQueries({ queryKey: ['plan'] }),
    ]);

  const favoriteMutation = useMutation({
    mutationFn: (favorite: boolean) => api.setFavorite(recipe.id, favorite),
    // Returning the promise keeps the optimistic value until the fresh recipe has arrived.
    onSuccess: async (_result, favorite) => {
      await invalidateRecipe();
      toast(favorite ? 'Als Favorit gespeichert.' : 'Aus den Favoriten entfernt.');
    },
    onError: (error) => toast(errorMessage(error), 'error'),
  });
  const favorite = favoriteMutation.isPending ? favoriteMutation.variables : recipe.favorite;

  const adopt = useMutation({
    mutationFn: () => api.adoptSuggestion(recipe.id),
    onSuccess: async () => {
      await Promise.all([invalidateRecipe(), queryClient.invalidateQueries({ queryKey: keys.taste })]);
      toast('In eure Favoriten übernommen.');
    },
    onError: (error) => toast(errorMessage(error), 'error'),
  });

  const newImage = useMutation({
    mutationFn: () => api.dishImage(recipe.id, true),
    onSuccess: invalidateRecipe,
    onError: (error) => toast(errorMessage(error), 'error'),
  });

  const remove = useMutation({
    mutationFn: () => api.deleteRecipe(recipe.id),
    onSuccess: () => {
      toast('Rezept gelöscht.');
      navigate('/rezepte', { replace: true });
      queryClient.removeQueries({ queryKey: keys.recipe(recipe.id) });
      void queryClient.invalidateQueries({ queryKey: ['recipes'] });
      void queryClient.invalidateQueries({ queryKey: ['plan'] });
      void queryClient.invalidateQueries({ queryKey: ['shopping'] });
    },
  });

  const factor = servings / recipe.servings;
  const suggested = recipe.status === 'suggested';
  const source = SOURCES.find((s) => s.key === recipe.source);
  const imported = recipe.source !== 'own' && recipe.source !== 'generated';
  const sourceRef = recipe.sourceRef && recipe.sourceRef !== source?.short && recipe.sourceRef !== source?.label ? recipe.sourceRef : null;
  const sourceUrl = recipe.sourceUrl && /^https?:\/\//i.test(recipe.sourceUrl) ? recipe.sourceUrl : null;
  const steps = [...recipe.steps].sort((a, b) => a.position - b.position);
  const rating = ratingSummary(recipe.rating);
  const nutrition: { label: string; value: number | null; unit: string }[] = [
    { label: 'Kalorien', value: recipe.kcal, unit: 'kcal' },
    { label: 'Eiweiß', value: recipe.proteinG, unit: 'g' },
    { label: 'Kohlenhydrate', value: recipe.carbsG, unit: 'g' },
    { label: 'Fett', value: recipe.fatG, unit: 'g' },
  ];
  const hasNutrition = nutrition.some((entry) => entry.value !== null);

  return (
    <div className="page">
      <Link to="/rezepte" className="text-forest-800 mb-2 inline-flex min-h-11 items-center gap-1 font-semibold hover:underline">
        <Icon name="chevronLeft" size={18} />
        Alle Rezepte
      </Link>

      <article>
        <RecipeImage recipe={recipe} className="aspect-[16/9] max-h-80 w-full rounded-3xl sm:aspect-[21/9]" />
        {recipe.imageGenerated ? (
          <p className="text-muted mt-1.5 flex flex-wrap items-center gap-x-3 text-xs">
            <span>Bild von der KI erstellt – kein Foto des Gerichts.</span>
            <button
              type="button"
              onClick={() => newImage.mutate()}
              disabled={newImage.isPending}
              className="text-forest-800 inline-flex min-h-11 items-center font-semibold underline disabled:opacity-60"
            >
              {newImage.isPending ? 'Neues Bild entsteht …' : 'Anderes Bild erstellen'}
            </button>
          </p>
        ) : null}

        <header className="mt-5">
          <div className="flex flex-wrap gap-1.5">
            <OriginBadge recipe={recipe} />
            {recipe.tags.map((tag) => (
              <Badge key={tag}>{tag}</Badge>
            ))}
          </div>
          <h1 className="mt-2 text-2xl sm:text-3xl">{recipe.title}</h1>
          {recipe.description ? <p className="text-muted mt-2 max-w-3xl text-lg">{recipe.description}</p> : null}
          <div className="mt-3">
            <RecipeMeta recipe={recipe} servings={servings} />
          </div>
          {recipe.inspiredBy.length ? (
            <p className="text-muted mt-2 text-sm">
              <Icon name="sparkle" size={14} className="mr-1 inline align-[-2px]" />
              Inspiriert von: {recipe.inspiredBy.join(', ')}
            </p>
          ) : null}
          <div className="text-muted mt-1 flex flex-wrap items-center gap-x-3 text-sm">
            <span>
              Quelle: {labelOf(SOURCES, recipe.source)}
              {sourceRef ? ` · ${sourceRef}` : ''}
            </span>
            {sourceUrl ? (
              <a
                href={sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-forest-800 inline-flex min-h-11 items-center gap-1 font-semibold underline"
              >
                <Icon name="link" size={15} />
                Zur Quelle
                <span className="sr-only"> (öffnet in einem neuen Tab)</span>
              </a>
            ) : null}
            {imported ? <span>Nur für den privaten Gebrauch</span> : null}
          </div>
        </header>

        <div className="mt-4 flex flex-wrap gap-2">
          {suggested ? (
            <Button variant="primary" icon="star" loading={adopt.isPending} onClick={() => adopt.mutate()}>
              In Favoriten übernehmen
            </Button>
          ) : null}
          <ButtonLink
            to={`/rezepte/${recipe.id}/kochen?portionen=${servings}`}
            variant={suggested ? 'dark' : 'primary'}
            icon="play"
          >
            Kochmodus
          </ButtonLink>
          <Button variant={suggested ? 'secondary' : 'dark'} icon="calendar" onClick={() => setPlanOpen(true)}>
            In den Wochenplan
          </Button>
          {suggested ? null : (
            <Button
              variant={favorite ? 'dark' : 'secondary'}
              aria-pressed={favorite}
              disabled={favoriteMutation.isPending}
              onClick={() => favoriteMutation.mutate(!favorite)}
            >
              <Icon name="star" size={18} fill={favorite ? 'currentColor' : 'none'} />
              Favorit
            </Button>
          )}
          <ButtonLink to={`/rezepte/${recipe.id}/bearbeiten`} icon="edit">
            Bearbeiten
          </ButtonLink>
          <Button variant="danger" icon="trash" onClick={() => setDeleteOpen(true)}>
            Löschen
          </Button>
        </div>

        <div className="mt-6 grid items-start gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <div className="grid gap-5">
            <Section
              title="Zutaten"
              actions={<Stepper label="Portionen" value={servings} onChange={setServings} min={1} max={24} step={0.5} format={formatServings} />}
            >
              <p className="text-muted -mt-2 mb-2 text-sm">
                Für {formatServings(servings)} {servings === 1 ? 'Portion' : 'Portionen'}
                {servings !== recipe.servings ? ` (Rezept: ${formatServings(recipe.servings)})` : ''}
              </p>
              {recipe.ingredients.length ? (
                <ul className="divide-line divide-y">
                  {recipe.ingredients.map((ingredient) => (
                    <li key={ingredient.id} className="flex gap-3 py-2.5">
                      <span className="w-24 shrink-0 text-right font-semibold tabular-nums">{scaledAmount(ingredient, factor)}</span>
                      <span className="min-w-0">
                        {/* The recipe's own wording ("Cherrytomaten") is more precise than the catalog name. */}
                        {ingredient.rawText || ingredient.name}
                        {ingredient.optional ? <span className="text-muted"> (optional)</span> : null}
                        {ingredient.note ? <span className="text-muted block text-sm">{ingredient.note}</span> : null}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted">Für dieses Rezept sind noch keine Zutaten hinterlegt.</p>
              )}
            </Section>

            <Section
              title="Nährwerte pro Portion"
              actions={hasNutrition && recipe.nutritionEstimated ? <Badge tone="warn">geschätzt</Badge> : null}
            >
              {hasNutrition ? (
                <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
                  {nutrition.map((entry) => (
                    <div key={entry.label} className="bg-forest-50 rounded-2xl px-3 py-2.5">
                      <dt className="text-muted text-xs font-semibold">{entry.label}</dt>
                      <dd className="text-lg font-bold tabular-nums">
                        {entry.value === null ? '–' : `${Math.round(entry.value).toLocaleString('de-DE')} ${entry.unit}`}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="text-muted">Für dieses Rezept liegen keine Nährwerte vor.</p>
              )}
              {recipe.costPerServingCents > 0 ? (
                <p className="mt-3 inline-flex items-center gap-1.5 font-semibold">
                  <Icon name="euro" size={16} />
                  ca. {formatCents(recipe.costPerServingCents)} pro Portion
                </p>
              ) : null}
            </Section>
          </div>

          <div className="grid gap-5">
            <Section title="Zubereitung">
              {steps.length ? (
                <ol className="grid gap-5">
                  {steps.map((step, index) => (
                    <li key={step.id} className="flex gap-3.5">
                      <span
                        aria-hidden="true"
                        className="bg-forest-900 flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-bold text-white"
                      >
                        {index + 1}
                      </span>
                      <div className="min-w-0 pt-1">
                        <span className="sr-only">Schritt {index + 1}: </span>
                        <p className="text-[1.05rem] leading-relaxed whitespace-pre-line">{step.text}</p>
                        {step.timerSec ? (
                          <p className="text-muted mt-1 text-sm font-semibold">
                            <Icon name="clock" size={14} className="mr-1 inline align-[-2px]" />
                            <span className="sr-only">Timer: </span>
                            {formatTimer(step.timerSec)}
                          </p>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-muted">Für dieses Rezept sind noch keine Schritte hinterlegt.</p>
              )}
            </Section>

            <Section title="Gut zu wissen">
              <ul className="flex flex-wrap gap-2">
                {recipe.equipment.map((key) => (
                  <li key={key}>
                    <Badge>
                      <Icon name={EQUIPMENT.find((e) => e.key === key)?.icon ?? 'pot'} size={13} />
                      {labelOf(EQUIPMENT, key)}
                    </Badge>
                  </li>
                ))}
                <li>
                  <Badge>{recipe.keepsDays === 1 ? 'Hält 1 Tag' : `Hält ${recipe.keepsDays} Tage`}</Badge>
                </li>
                {recipe.mealPrepFriendly ? (
                  <li>
                    <Badge tone="accent">Gut zum Vorkochen</Badge>
                  </li>
                ) : null}
                {recipe.kidFriendly ? (
                  <li>
                    <Badge tone="accent">Kinderfreundlich</Badge>
                  </li>
                ) : null}
              </ul>
              <p className="text-muted mt-3 text-sm">
                {recipe.prepMin > 0 ? `Vorbereitung ${recipe.prepMin} Min` : null}
                {recipe.prepMin > 0 && recipe.cookMin > 0 ? ' · ' : null}
                {recipe.cookMin > 0 ? `Kochzeit ${recipe.cookMin} Min` : null}
              </p>
              {recipe.cookedCount > 0 ? (
                <p className="mt-2 inline-flex items-center gap-1.5 font-semibold">
                  {rating ? <Icon name={rating.icon} size={16} /> : null}
                  {recipe.cookedCount}× gekocht{rating ? ` · ${rating.text}` : ''}
                </p>
              ) : null}
            </Section>
          </div>
        </div>
      </article>

      <PlanModal recipe={recipe} open={planOpen} onClose={() => setPlanOpen(false)} />

      <Modal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="Rezept löschen?"
        footer={
          <>
            <Button onClick={() => setDeleteOpen(false)}>Abbrechen</Button>
            <Button variant="danger" icon="trash" loading={remove.isPending} onClick={() => remove.mutate()}>
              Endgültig löschen
            </Button>
          </>
        }
      >
        <p>„{recipe.title}“ wird dauerhaft gelöscht. Das lässt sich nicht rückgängig machen.</p>
        {remove.isError ? (
          <div className="mt-3">
            <Notice tone="error">{errorMessage(remove.error)}</Notice>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

function PlanModal({ recipe, open, onClose }: { recipe: RecipeDetailDto; open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [weekStart, setWeekStart] = useState(() => defaultPlanWeek());
  const [dayIndex, setDayIndex] = useState(() => {
    const today = todayIso();
    return weekStartOf(today) === defaultPlanWeek(today) ? weekdayIndex(today) : 0;
  });
  const [slot, setSlot] = useState<SlotKey>('dinner');
  const date = addDays(weekStart, dayIndex);

  // Adding to an occupied slot replaces the dish there, so show what would be replaced.
  const plan = useQuery({ queryKey: keys.plan(weekStart), queryFn: () => api.plan(weekStart), enabled: open });
  const occupied = plan.data?.plan?.entries.find((entry) => entry.date === date && entry.slot === slot);

  const add = useMutation({
    mutationFn: (input: { weekStart: string; date: string; slot: SlotKey }) =>
      api.addEntry(input.weekStart, { date: input.date, slot: input.slot, recipeId: recipe.id }),
    onSuccess: (result, input) => {
      queryClient.setQueryData(keys.plan(input.weekStart), result);
      void queryClient.invalidateQueries({ queryKey: keys.plan(input.weekStart) });
      void queryClient.invalidateQueries({ queryKey: keys.shopping(input.weekStart) });
      void queryClient.invalidateQueries({ queryKey: keys.prep(input.weekStart) });
      void queryClient.invalidateQueries({ queryKey: keys.nutrition(input.weekStart) });
      toast('Zum Wochenplan hinzugefügt.');
    },
  });
  const added = add.isSuccess ? add.variables : null;

  const close = () => {
    add.reset();
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title="In den Wochenplan"
      footer={
        added ? (
          <>
            <Button onClick={() => add.reset()}>Noch einmal einplanen</Button>
            <ButtonLink to={`/woche/${added.weekStart}`} variant="primary" icon="calendar">
              Zum Wochenplan
            </ButtonLink>
          </>
        ) : (
          <>
            <Button onClick={close}>Abbrechen</Button>
            <Button variant="primary" icon="check" loading={add.isPending} onClick={() => add.mutate({ weekStart, date, slot })}>
              Einplanen
            </Button>
          </>
        )
      }
    >
      {added ? (
        <Notice tone="success">
          „{recipe.title}“ ist für {WEEKDAYS[weekdayIndex(added.date)]}, {formatDayMonth(added.date)} ({labelOf(SLOTS, added.slot)})
          eingeplant.
        </Notice>
      ) : (
        <div className="grid gap-5">
          <div className="flex justify-center">
            <WeekNav weekStart={weekStart} onChange={setWeekStart} />
          </div>

          <div role="group" aria-label="Wochentag">
            <p className="label" aria-hidden="true">
              Wochentag
            </p>
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
              {WEEKDAYS.map((weekday, index) => {
                const selected = index === dayIndex;
                const day = addDays(weekStart, index);
                return (
                  <button
                    key={weekday}
                    type="button"
                    aria-pressed={selected}
                    aria-label={`${weekday}, ${formatDayMonth(day)}`}
                    onClick={() => setDayIndex(index)}
                    className={cx(
                      'relative flex min-h-14 flex-col items-center justify-center rounded-2xl border px-1 py-1.5 leading-tight transition-colors',
                      selected ? 'border-forest-900 bg-forest-900 text-white' : 'border-line hover:bg-forest-50 bg-white',
                    )}
                  >
                    {selected ? (
                      <span className="bg-accent text-forest-950 absolute -top-1.5 -right-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full">
                        <Icon name="check" size={13} strokeWidth={3} />
                      </span>
                    ) : null}
                    <span className="font-bold">{weekday.slice(0, 2)}</span>
                    <span className={cx('text-xs', selected ? 'text-forest-100' : 'text-muted')}>{formatDayMonth(day)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div role="group" aria-label="Mahlzeit">
            <p className="label" aria-hidden="true">
              Mahlzeit
            </p>
            <div className="flex flex-wrap gap-2">
              {SLOTS.map((option) => (
                <Chip key={option.key} selected={option.key === slot} onToggle={() => setSlot(option.key)}>
                  {option.label}
                </Chip>
              ))}
            </div>
          </div>

          <div aria-live="polite">
            {occupied && occupied.recipe.id !== recipe.id ? (
              <Notice tone="warn">Hier ist schon „{occupied.recipe.title}“ geplant – das Gericht wird ersetzt.</Notice>
            ) : occupied ? (
              <Notice tone="info">Dieses Rezept ist hier bereits eingeplant.</Notice>
            ) : null}
          </div>

          {add.isError ? <Notice tone="error">{errorMessage(add.error)}</Notice> : null}
        </div>
      )}
    </Modal>
  );
}
