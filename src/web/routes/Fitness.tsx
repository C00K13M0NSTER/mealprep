import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { calculateTargets } from '../../fitness/calculator';
import { formatDayMonth, todayIso } from '../../shared/dates';
import { ACTIVITY_LEVELS, FITNESS_GOALS, FITNESS_MEALS, FITNESS_PACES, WEEKDAYS, labelOf } from '../../shared/domain';
import { fitnessProfileSchema, type FitnessProfile } from '../../shared/schemas';
import type { FitnessDayDto, FitnessDto, FitnessMealDto, FitnessTargetsDto, MemberDto } from '../../shared/types';
import { Icon } from '../components/icons';
import { MemberAvatar } from '../components/member';
import { Button, Chip, cx, EmptyState, Field, IconButton, Notice, PageHeader, PageLoader, Stepper, useToast } from '../components/ui';
import { api, errorMessage, keys } from '../lib/api';
import { defaultPlanWeek, WeekNav } from '../lib/week';

const MEMBER_KEY = 'mealprep.fitness.member';
const whole = (value: number) => Math.round(value).toLocaleString('de-DE');
const mealLabel = (slot: FitnessMealDto['slot']) => (slot === 'extra' ? 'Extra-Eiweiß' : labelOf(FITNESS_MEALS, slot));

const DEFAULT_PROFILE: FitnessProfile = {
  sex: 'male',
  age: 35,
  heightCm: 178,
  weightKg: 80,
  activity: 'light',
  goal: 'maintain',
  pace: 'normal',
  proteinTargetG: null,
  meals: ['breakfast', 'lunch', 'snack', 'dinner'],
};

export function FitnessPage() {
  const settings = useQuery({ queryKey: keys.settings, queryFn: api.settings });
  const [memberId, setMemberId] = useState<string | null>(() => window.localStorage.getItem(MEMBER_KEY));
  const [weekStart, setWeekStart] = useState(() => defaultPlanWeek());

  const adults = settings.data?.members.filter((member) => member.kind === 'adult') ?? [];
  const active = adults.find((member) => member.id === memberId) ?? adults[0] ?? null;
  const choose = (member: MemberDto) => {
    window.localStorage.setItem(MEMBER_KEY, member.id);
    setMemberId(member.id);
  };

  return (
    <div className="page">
      <PageHeader
        title="Fitness"
        subtitle="Rechner, Eiweiß-Ziel und ein Tagesplan rund um eure geplanten Gerichte"
        actions={active ? <WeekNav weekStart={weekStart} onChange={setWeekStart} /> : null}
      />
      {settings.isPending ? (
        <PageLoader label="Lädt …" />
      ) : settings.isError ? (
        <Notice tone="error">{errorMessage(settings.error)}</Notice>
      ) : !active ? (
        <EmptyState
          icon="dumbbell"
          title="Noch keine erwachsene Person angelegt"
          action={
            <Link
              to="/profil"
              className="bg-accent text-forest-950 hover:bg-accent-strong inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-5 font-semibold transition-colors"
            >
              <Icon name="user" size={18} />
              Zum Profil
            </Link>
          }
        >
          Der Fitness-Plan gilt pro Person. Legt unter „Budget & Personen“ jemanden an.
        </EmptyState>
      ) : (
        <>
          {adults.length > 1 ? (
            <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label="Person wählen">
              {adults.map((member) => (
                <Chip key={member.id} selected={member.id === active.id} onToggle={() => choose(member)} leading={<MemberAvatar member={member} size="sm" />}>
                  {member.name}
                </Chip>
              ))}
            </div>
          ) : null}
          <MemberFitness key={active.id} member={active} weekStart={weekStart} />
        </>
      )}
    </div>
  );
}

function MemberFitness({ member, weekStart }: { member: MemberDto; weekStart: string }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const queryKey = keys.fitness(member.id, weekStart);
  const fitness = useQuery({ queryKey, queryFn: () => api.fitness(member.id, weekStart) });
  const store = (data: FitnessDto) => queryClient.setQueryData(keys.fitness(member.id, data.weekStart), data);

  const save = useMutation({
    mutationFn: (profile: FitnessProfile) => api.saveFitness(member.id, weekStart, profile),
    onSuccess: (data) => {
      store(data);
      // Other weeks were calculated with the old targets.
      queryClient.invalidateQueries({ queryKey: ['fitness', member.id], predicate: (query) => query.queryKey[2] !== data.weekStart });
      setEditing(false);
    },
    onError: (error) => toast(errorMessage(error), 'error'),
  });
  const swap = useMutation({
    mutationFn: (input: { date: string; slot: FitnessMealDto['slot'] }) => api.swapFitness(member.id, input.date, input.slot),
    onSuccess: store,
    onError: (error) => toast(errorMessage(error), 'error'),
  });
  const shopping = useMutation({
    mutationFn: () => api.fitnessShopping(member.id, weekStart),
    onSuccess: ({ added }) => {
      queryClient.invalidateQueries({ queryKey: keys.shopping(weekStart) });
      queryClient.invalidateQueries({ queryKey: keys.plan(weekStart) });
      toast(added === 1 ? '1 Artikel steht auf der Einkaufsliste.' : `${added} Artikel stehen auf der Einkaufsliste.`);
    },
    onError: (error) => toast(errorMessage(error), 'error'),
  });

  if (fitness.isPending) return <PageLoader label="Fitness-Plan lädt …" />;
  if (fitness.isError) {
    return (
      <Notice tone="error" action={<Button size="sm" onClick={() => void fitness.refetch()}>Erneut versuchen</Button>}>
        {errorMessage(fitness.error)}
      </Notice>
    );
  }
  const { profile, targets, days, hasPlan } = fitness.data;

  if (!profile || !targets || editing) {
    return (
      <Calculator
        name={member.name}
        initial={profile ?? DEFAULT_PROFILE}
        isNew={!profile}
        saving={save.isPending}
        onSave={(next) => save.mutate(next)}
        onCancel={profile ? () => setEditing(false) : undefined}
      />
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <TargetsCard
        profile={profile}
        targets={targets}
        saving={save.isPending}
        onProtein={(proteinTargetG) => save.mutate({ ...profile, proteinTargetG })}
        onEdit={() => setEditing(true)}
      />

      <section aria-labelledby="fitness-woche">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 id="fitness-woche" className="text-xl">
            Dein Tagesplan
          </h2>
          <Button
            icon="cart"
            onClick={() => shopping.mutate()}
            loading={shopping.isPending}
            disabled={!hasPlan}
            title={hasPlan ? undefined : 'Für diese Woche gibt es noch keinen Wochenplan'}
          >
            Zutaten auf die Einkaufsliste
          </Button>
        </div>
        {!hasPlan ? (
          <div className="mb-3">
            <Notice>
              Für diese Woche gibt es noch keinen Wochenplan – der Tagesplan füllt deshalb alle Mahlzeiten selbst.{' '}
              <Link to={`/woche/${weekStart}`} className="font-semibold underline underline-offset-2">
                Woche planen
              </Link>
            </Notice>
          </div>
        ) : null}
        <ol className="flex flex-col gap-3">
          {days.map((day, index) => (
            <DayCard
              key={day.date}
              day={day}
              weekday={WEEKDAYS[index] ?? ''}
              targets={targets}
              swapping={swap.isPending ? swap.variables : null}
              onSwap={(slot) => swap.mutate({ date: day.date, slot })}
            />
          ))}
        </ol>
      </section>

      <Notice tone="info">
        Alle Werte sind Richtwerte: Der Bedarf wird nach der Mifflin-St-Jeor-Formel geschätzt, die Nährwerte stammen aus unserem
        Zutatenkatalog. Der Plan ersetzt keine ärztliche oder ernährungsmedizinische Beratung und ist nicht für Schwangere, Stillende,
        Jugendliche oder Menschen mit Erkrankungen gedacht.
      </Notice>
    </div>
  );
}

// ------------------------------------------------------------------ targets
function Stat({ label, value, unit, strong }: { label: string; value: string; unit: string; strong?: boolean }) {
  return (
    <div className={cx('rounded-2xl p-4', strong ? 'bg-forest-900 text-white' : 'bg-forest-50')}>
      <dt className={cx('text-sm font-semibold', strong ? 'text-forest-100' : 'text-muted')}>{label}</dt>
      <dd className="mt-1 text-2xl font-extrabold tabular-nums">
        {value} <span className="text-base font-semibold">{unit}</span>
      </dd>
    </div>
  );
}

function changeText(targets: FitnessTargetsDto): string {
  const kg = Math.abs(targets.weeklyChangeKg).toLocaleString('de-DE', { maximumFractionDigits: 1 });
  if (targets.weeklyChangeKg <= -0.05) return `Das entspricht etwa ${kg} kg weniger pro Woche.`;
  if (targets.weeklyChangeKg >= 0.05) return `Das entspricht etwa ${kg} kg mehr pro Woche.`;
  return 'Damit bleibt dein Gewicht etwa gleich.';
}

function TargetsCard({
  profile,
  targets,
  saving,
  onProtein,
  onEdit,
}: {
  profile: FitnessProfile;
  targets: FitnessTargetsDto;
  saving: boolean;
  onProtein: (grams: number | null) => void;
  onEdit: () => void;
}) {
  return (
    <section className="card p-5 sm:p-6" aria-labelledby="fitness-ziele">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="fitness-ziele" className="text-xl">
            Deine Ziele pro Tag
          </h2>
          <p className="text-muted mt-1 text-sm">
            {labelOf(FITNESS_GOALS, profile.goal)} · Grundumsatz {whole(targets.bmr)} kcal · Verbrauch {whole(targets.tdee)} kcal.{' '}
            {changeText(targets)}
          </p>
        </div>
        <Button icon="edit" onClick={onEdit}>
          Rechner
        </Button>
      </div>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Kalorien" value={whole(targets.kcal)} unit="kcal" />
        <Stat label="Eiweiß" value={whole(targets.proteinG)} unit="g" strong />
        <Stat label="Kohlenhydrate" value={whole(targets.carbsG)} unit="g" />
        <Stat label="Fett" value={whole(targets.fatG)} unit="g" />
      </dl>

      <div className="border-line mt-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t pt-4">
        <div>
          <p className="font-bold">Wie viel Eiweiß möchtest du am Tag essen?</p>
          <p className="text-muted text-sm">
            {targets.proteinPerKg.toLocaleString('de-DE')} g pro kg Körpergewicht
            {profile.proteinTargetG === null ? ' – unsere Empfehlung' : ` – empfohlen wären ${targets.recommendedProteinG} g`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Stepper
            label="Eiweiß pro Tag"
            value={targets.proteinG}
            min={40}
            max={350}
            step={5}
            format={(value) => `${value} g`}
            onChange={(value) => !saving && onProtein(value)}
          />
          {profile.proteinTargetG !== null ? (
            <Button size="sm" onClick={() => onProtein(null)} disabled={saving}>
              Empfehlung
            </Button>
          ) : null}
        </div>
      </div>
      {targets.notes.length ? (
        <ul className="mt-4 flex flex-col gap-2">
          {targets.notes.map((note) => (
            <li key={note}>
              <Notice tone="warn">{note}</Notice>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

// ------------------------------------------------------------------ day plan
function Progress({ label, value, target, unit }: { label: string; value: number; target: number; unit: string }) {
  const percent = target > 0 ? Math.min(100, Math.round((value / target) * 100)) : 0;
  const reached = target > 0 && value >= target * 0.95;
  return (
    <div className="min-w-36 flex-1">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="text-muted font-semibold">{label}</span>
        <span className="font-bold tabular-nums">
          {whole(value)} <span className="text-muted font-semibold">/ {whole(target)} {unit}</span>
        </span>
      </div>
      <div
        className="bg-forest-50 mt-1 h-2.5 overflow-hidden rounded-full"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={target}
        aria-valuenow={Math.min(value, target)}
        aria-valuetext={`${whole(value)} von ${whole(target)} ${unit}`}
      >
        <div className={cx('h-full rounded-full', reached ? 'bg-accent-strong' : 'bg-forest-700')} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

function DayCard({
  day,
  weekday,
  targets,
  swapping,
  onSwap,
}: {
  day: FitnessDayDto;
  weekday: string;
  targets: FitnessTargetsDto;
  swapping: { date: string; slot: FitnessMealDto['slot'] } | null | undefined;
  onSwap: (slot: FitnessMealDto['slot']) => void;
}) {
  const today = day.date === todayIso();
  return (
    <li className={cx('card p-4 sm:p-5', today && 'ring-forest-800 ring-2')}>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <h3 className="w-32 shrink-0 text-lg leading-tight">
          {weekday}
          <span className="text-muted block text-sm font-semibold">
            {formatDayMonth(day.date)}
            {today ? ' · heute' : ''}
          </span>
        </h3>
        <Progress label="Eiweiß" value={day.total.proteinG} target={targets.proteinG} unit="g" />
        <Progress label="Kalorien" value={day.total.kcal} target={targets.kcal} unit="kcal" />
      </div>

      <ul className="border-line mt-4 flex flex-col border-t">
        {day.meals.map((meal) => {
          const busy = swapping?.date === day.date && swapping.slot === meal.slot;
          return (
            <li key={`${meal.slot}-${meal.title}`} className="border-line flex items-start gap-3 border-b py-3 last:border-b-0 last:pb-0">
              <div className="min-w-0 flex-1">
                <p className="text-muted text-sm font-semibold">
                  {mealLabel(meal.slot)}
                  {meal.kind === 'planned' ? ' · aus dem Wochenplan' : ''}
                </p>
                {meal.recipeId ? (
                  <Link to={`/rezepte/${meal.recipeId}`} className="font-bold underline-offset-2 hover:underline">
                    {meal.title}
                  </Link>
                ) : (
                  <p className="font-bold">{meal.title}</p>
                )}
                {meal.parts.length ? <p className="mt-0.5">{meal.parts.map((part) => part.label).join(' + ')}</p> : null}
                {meal.prep ? <p className="text-muted mt-0.5 text-sm">{meal.prep}</p> : null}
              </div>
              <div className="shrink-0 text-right">
                {meal.macros ? (
                  <>
                    <p className="font-extrabold tabular-nums">{whole(meal.macros.proteinG)} g Eiweiß</p>
                    <p className="text-muted text-sm tabular-nums">{whole(meal.macros.kcal)} kcal</p>
                  </>
                ) : (
                  <p className="text-muted text-sm">Nährwerte unbekannt</p>
                )}
              </div>
              {meal.canSwap ? (
                <IconButton
                  icon="swap"
                  label={`Anderer Vorschlag: ${mealLabel(meal.slot)} am ${weekday}`}
                  onClick={() => onSwap(meal.slot)}
                  disabled={busy}
                  className="border-line shrink-0 border bg-white"
                />
              ) : (
                <span className="w-11 shrink-0" aria-hidden="true" />
              )}
            </li>
          );
        })}
        {!day.meals.length ? <li className="text-muted py-3 text-sm">Für diesen Tag gibt es keine passenden Vorschläge.</li> : null}
      </ul>

      {day.notes.length ? (
        <ul className="text-muted mt-3 flex flex-col gap-1 text-sm">
          {day.notes.map((note) => (
            <li key={note} className="flex items-start gap-2">
              <Icon name="info" size={16} className="mt-0.5 shrink-0" />
              {note}
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

// ------------------------------------------------------------------ calculator
type NumberField = 'age' | 'heightCm' | 'weightKg';
const NUMBER_FIELDS: { key: NumberField; label: string; unit: string; step: number }[] = [
  { key: 'age', label: 'Alter', unit: 'Jahre', step: 1 },
  { key: 'heightCm', label: 'Größe', unit: 'cm', step: 1 },
  { key: 'weightKg', label: 'Gewicht', unit: 'kg', step: 0.5 },
];
const PER_KG = [1.6, 2.0, 2.2];

function Calculator({
  name,
  initial,
  isNew,
  saving,
  onSave,
  onCancel,
}: {
  name: string;
  initial: FitnessProfile;
  isNew: boolean;
  saving: boolean;
  onSave: (profile: FitnessProfile) => void;
  onCancel?: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  // Typed text is kept as is, so "8" on the way to "82" is not corrected while typing.
  const [text, setText] = useState<Record<NumberField, string>>({
    age: String(initial.age),
    heightCm: String(initial.heightCm),
    weightKg: String(initial.weightKg).replace('.', ','),
  });
  useEffect(() => {
    setDraft((current) => ({
      ...current,
      age: Math.round(Number(text.age.replace(',', '.'))),
      heightCm: Number(text.heightCm.replace(',', '.')),
      weightKg: Number(text.weightKg.replace(',', '.')),
    }));
  }, [text]);

  const set = (patch: Partial<FitnessProfile>) => setDraft((current) => ({ ...current, ...patch }));
  const parsed = useMemo(() => fitnessProfileSchema.safeParse(draft), [draft]);
  const targets = parsed.success ? calculateTargets(parsed.data) : null;
  const invalid = (key: NumberField) => !parsed.success && parsed.error.issues.some((issue) => issue.path[0] === key);
  const toggleMeal = (key: FitnessProfile['meals'][number]) => {
    const meals = draft.meals.includes(key) ? draft.meals.filter((m) => m !== key) : [...draft.meals, key];
    if (meals.length) set({ meals: FITNESS_MEALS.map((m) => m.key).filter((m) => meals.includes(m)) });
  };

  return (
    <form
      className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"
      onSubmit={(event) => {
        event.preventDefault();
        if (parsed.success) onSave(parsed.data);
      }}
    >
      <section className="card flex flex-col gap-6 p-5 sm:p-6" aria-labelledby="fitness-rechner">
        <div>
          <h2 id="fitness-rechner" className="text-xl">
            Fitness-Rechner für {name}
          </h2>
          <p className="text-muted mt-1 text-sm">
            Aus diesen Angaben schätzen wir deinen Kalorienbedarf. Sie bleiben in eurem Haushalt gespeichert und werden nirgends
            geteilt.
          </p>
        </div>

        <fieldset>
          <legend className="label">Geschlecht (für die Formel)</legend>
          <div className="flex flex-wrap gap-2">
            <Chip selected={draft.sex === 'male'} onToggle={() => set({ sex: 'male' })}>
              Männlich
            </Chip>
            <Chip selected={draft.sex === 'female'} onToggle={() => set({ sex: 'female' })}>
              Weiblich
            </Chip>
          </div>
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-3">
          {NUMBER_FIELDS.map((field) => (
            <Field
              key={field.key}
              label={`${field.label} (${field.unit})`}
              error={invalid(field.key) ? (field.key === 'age' ? 'Ab 18 Jahren' : 'Bitte prüfen') : undefined}
            >
              {(props) => (
                <input
                  {...props}
                  className="input"
                  inputMode="decimal"
                  value={text[field.key]}
                  onChange={(event) => setText((current) => ({ ...current, [field.key]: event.target.value }))}
                />
              )}
            </Field>
          ))}
        </div>

        <fieldset>
          <legend className="label">Wie aktiv bist du?</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {ACTIVITY_LEVELS.map((level) => (
              <button
                key={level.key}
                type="button"
                aria-pressed={draft.activity === level.key}
                onClick={() => set({ activity: level.key })}
                className={cx(
                  'min-h-14 rounded-2xl border-2 px-4 py-2 text-left transition-colors',
                  draft.activity === level.key ? 'border-forest-800 bg-forest-50' : 'border-line hover:border-forest-200 bg-white',
                )}
              >
                <span className="block font-bold">{level.label}</span>
                <span className="text-muted block text-sm">{level.hint}</span>
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="label">Was ist dein Ziel?</legend>
          <div className="flex flex-wrap gap-2">
            {FITNESS_GOALS.map((goal) => (
              <Chip key={goal.key} selected={draft.goal === goal.key} onToggle={() => set({ goal: goal.key })} icon={goal.icon}>
                {goal.label}
              </Chip>
            ))}
          </div>
          {draft.goal !== 'maintain' ? (
            <div className="mt-3 flex flex-wrap items-center gap-2" role="group" aria-label="Tempo">
              <span className="text-muted text-sm font-semibold">Tempo:</span>
              {FITNESS_PACES.map((pace) => (
                <Chip key={pace.key} selected={draft.pace === pace.key} onToggle={() => set({ pace: pace.key })}>
                  {pace.label}
                </Chip>
              ))}
            </div>
          ) : null}
        </fieldset>

        <fieldset>
          <legend className="label">Wie viel Eiweiß möchtest du am Tag essen?</legend>
          <div className="flex flex-wrap items-center gap-2">
            <Chip selected={draft.proteinTargetG === null} onToggle={() => set({ proteinTargetG: null })}>
              Empfehlung{targets ? ` · ${targets.recommendedProteinG} g` : ''}
            </Chip>
            {PER_KG.map((perKg) => {
              const grams = Math.round((perKg * draft.weightKg) / 5) * 5;
              if (!Number.isFinite(grams) || grams < 40 || grams > 350) return null;
              return (
                <Chip key={perKg} selected={draft.proteinTargetG === grams} onToggle={() => set({ proteinTargetG: grams })}>
                  {perKg.toLocaleString('de-DE', { minimumFractionDigits: 1 })} g pro kg · {grams} g
                </Chip>
              );
            })}
          </div>
          {targets ? (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <span className="text-muted text-sm font-semibold">Oder genau:</span>
              <Stepper
                label="Eiweiß pro Tag"
                value={targets.proteinG}
                min={40}
                max={350}
                step={5}
                format={(value) => `${value} g`}
                onChange={(proteinTargetG) => set({ proteinTargetG })}
              />
            </div>
          ) : null}
        </fieldset>

        <fieldset>
          <legend className="label">Welche Mahlzeiten soll der Plan füllen?</legend>
          <div className="flex flex-wrap gap-2">
            {FITNESS_MEALS.map((meal) => (
              <Chip key={meal.key} selected={draft.meals.includes(meal.key)} onToggle={() => toggleMeal(meal.key)}>
                {meal.label}
              </Chip>
            ))}
          </div>
          <p className="text-muted mt-2 text-sm">
            Steht für eine Mahlzeit schon ein Gericht im Wochenplan, zählt dieses. Vorschläge gibt es nur für die Lücken.
          </p>
        </fieldset>
      </section>

      <aside className="card h-fit p-5 sm:p-6 lg:sticky lg:top-4" aria-live="polite">
        <h2 className="text-xl">Dein Ergebnis</h2>
        {targets ? (
          <>
            <dl className="mt-4 grid grid-cols-2 gap-3">
              <Stat label="Kalorien" value={whole(targets.kcal)} unit="kcal" />
              <Stat label="Eiweiß" value={whole(targets.proteinG)} unit="g" strong />
              <Stat label="Kohlenhydrate" value={whole(targets.carbsG)} unit="g" />
              <Stat label="Fett" value={whole(targets.fatG)} unit="g" />
            </dl>
            <p className="text-muted mt-4 text-sm">
              Grundumsatz {whole(targets.bmr)} kcal, mit Bewegung {whole(targets.tdee)} kcal am Tag. {changeText(targets)}
            </p>
            {targets.notes.length ? (
              <ul className="mt-3 flex flex-col gap-2">
                {targets.notes.map((note) => (
                  <li key={note}>
                    <Notice tone="warn">{note}</Notice>
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        ) : (
          <p className="text-muted mt-3">Bitte Alter, Größe und Gewicht prüfen – dann rechnen wir.</p>
        )}
        <div className="mt-5 flex flex-wrap gap-2">
          <Button type="submit" variant="primary" icon="check" loading={saving} disabled={!parsed.success}>
            {isNew ? 'Plan erstellen' : 'Speichern'}
          </Button>
          {onCancel ? <Button onClick={onCancel}>Abbrechen</Button> : null}
        </div>
      </aside>
    </form>
  );
}
