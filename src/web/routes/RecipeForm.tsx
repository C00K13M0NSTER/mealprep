import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import type { z } from 'zod';
import {
  CARD_TAGS,
  CUISINES,
  EQUIPMENT,
  SOURCES,
  UNITS,
  labelOf,
  type CuisineKey,
  type EquipmentKey,
  type SourceKey,
  type UnitKey,
} from '../../shared/domain';
import { parseIngredientLine } from '../../shared/ingredients';
import { recipeInputSchema, type RecipeInput } from '../../shared/schemas';
import type { CatalogItemDto, RecipeDetailDto } from '../../shared/types';
import {
  Button,
  Chip,
  Field,
  IconButton,
  Notice,
  PageHeader,
  PageLoader,
  Section,
  Spinner,
  Stepper,
  Toggle,
  cx,
  useToast,
} from '../components/ui';
import { api, errorMessage, keys } from '../lib/api';
import { ImageError, downscaleImage, imageUrlForKey } from '../lib/image';

// ------------------------------------------------------------------ form model
interface ImportState {
  draft: RecipeInput;
  warnings: string[];
  method: 'jsonld' | 'microdata' | 'kptncook' | 'llm';
}

interface IngredientRow {
  key: number;
  qty: string;
  unit: UnitKey | '';
  name: string;
  note: string;
  optional: boolean;
  /** Catalog mapping that came with the recipe or draft; it only holds while the name is unchanged. */
  mapped: { id: string; forName: string } | null;
}

interface StepRow {
  key: number;
  text: string;
  timerMin: string;
}

interface FormValues {
  title: string;
  description: string;
  source: SourceKey;
  sourceRef: string;
  sourceUrl: string;
  imageKey: string | null;
  imageUrl: string | null;
  servings: string;
  prepMin: string;
  cookMin: string;
  cuisine: CuisineKey | '';
  equipment: EquipmentKey[];
  tags: string[];
  mealPrepFriendly: boolean;
  kidFriendly: boolean;
  favorite: boolean;
  keepsDays: number;
  kcal: string;
  proteinG: string;
  carbsG: string;
  fatG: string;
  ingredients: IngredientRow[];
  steps: StepRow[];
}

type Errors = Record<string, string>;
type ResolveIngredient = (row: IngredientRow) => { id: string; name: string } | null;

const EDITABLE_SOURCES = SOURCES.filter((source) => source.key !== 'generated');
const MAX_TAGS = 12;
const MAX_INGREDIENTS = 60;
const MAX_STEPS = 40;
/** Errors that are rendered right next to their field; everything else goes into the summary. */
const INLINE_FIELDS = new Set([
  'title',
  'description',
  'sourceRef',
  'sourceUrl',
  'servings',
  'prepMin',
  'cookMin',
  'kcal',
  'proteinG',
  'carbsG',
  'fatG',
]);
const SUMMARY_LABELS: Record<string, string> = { tags: 'Tags', ingredients: 'Zutaten', steps: 'Schritte', keepsDays: 'Haltbarkeit' };
const ROW_LABELS: Record<string, string> = { qty: 'Menge', name: 'Zutat', note: 'Notiz', text: 'Text', timer: 'Timer' };

let lastRowKey = 0;
const nextKey = () => ++lastRowKey;

const emptyIngredient = (): IngredientRow => ({ key: nextKey(), qty: '', unit: '', name: '', note: '', optional: false, mapped: null });
const emptyStep = (): StepRow => ({ key: nextKey(), text: '', timerMin: '' });

const numberToField = (value: number | null | undefined) =>
  value === null || value === undefined ? '' : String(Math.round(value * 100) / 100).replace('.', ',');

const FRACTIONS: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75 };

/** Accepts "1,5", "1.5", "1/2" and "½". Returns null for an empty field. */
function parseDecimal(raw: string): number | null | 'invalid' {
  const text = raw.trim();
  if (!text) return null;
  const symbol = FRACTIONS[text];
  if (symbol !== undefined) return symbol;
  const fraction = text.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (fraction) {
    const divisor = Number(fraction[2]);
    return divisor ? Number(fraction[1]) / divisor : 'invalid';
  }
  return /^\d+(?:[.,]\d+)?$/.test(text) ? Number(text.replace(',', '.')) : 'invalid';
}

function valuesFromInput(input: RecipeInput, imageUrl: string | null): FormValues {
  return {
    title: input.title,
    description: input.description,
    source: input.source,
    sourceRef: input.sourceRef ?? '',
    sourceUrl: input.sourceUrl ?? '',
    imageKey: input.imageKey,
    imageUrl,
    servings: numberToField(input.servings),
    prepMin: input.prepMin ? numberToField(input.prepMin) : '',
    cookMin: input.cookMin ? numberToField(input.cookMin) : '',
    cuisine: input.cuisine ?? '',
    equipment: input.equipment,
    tags: input.tags,
    mealPrepFriendly: input.mealPrepFriendly,
    kidFriendly: input.kidFriendly,
    favorite: input.favorite,
    keepsDays: Math.min(7, Math.max(1, Math.round(input.keepsDays))),
    kcal: numberToField(input.kcal),
    proteinG: numberToField(input.proteinG),
    carbsG: numberToField(input.carbsG),
    fatG: numberToField(input.fatG),
    ingredients: input.ingredients.length
      ? input.ingredients.map((ingredient) => ({
          key: nextKey(),
          qty: numberToField(ingredient.qty),
          unit: ingredient.unit ?? '',
          name: ingredient.rawText,
          note: ingredient.note ?? '',
          optional: ingredient.optional,
          mapped: ingredient.ingredientId ? { id: ingredient.ingredientId, forName: ingredient.rawText.trim() } : null,
        }))
      : [emptyIngredient()],
    steps: input.steps.length
      ? input.steps.map((step) => ({ key: nextKey(), text: step.text, timerMin: step.timerSec ? numberToField(step.timerSec / 60) : '' }))
      : [emptyStep()],
  };
}

const EMPTY_INPUT: RecipeInput = {
  title: '',
  description: '',
  source: 'own',
  sourceRef: null,
  sourceUrl: null,
  imageKey: null,
  servings: 4,
  prepMin: 0,
  cookMin: 0,
  kcal: null,
  proteinG: null,
  carbsG: null,
  fatG: null,
  mealPrepFriendly: false,
  keepsDays: 1,
  kidFriendly: false,
  favorite: false,
  equipment: [],
  cuisine: null,
  tags: [],
  ingredients: [],
  steps: [],
};

function valuesFromRecipe(recipe: RecipeDetailDto): FormValues {
  // Estimated nutrition must not be sent back, otherwise it would be stored as if it came from the source.
  const estimated = recipe.nutritionEstimated;
  return valuesFromInput(
    {
      title: recipe.title,
      description: recipe.description,
      source: recipe.source,
      sourceRef: recipe.sourceRef,
      sourceUrl: recipe.sourceUrl,
      imageKey: recipe.imageKey,
      servings: recipe.servings,
      prepMin: recipe.prepMin,
      cookMin: recipe.cookMin,
      kcal: estimated ? null : recipe.kcal,
      proteinG: estimated ? null : recipe.proteinG,
      carbsG: estimated ? null : recipe.carbsG,
      fatG: estimated ? null : recipe.fatG,
      mealPrepFriendly: recipe.mealPrepFriendly,
      keepsDays: recipe.keepsDays,
      kidFriendly: recipe.kidFriendly,
      favorite: recipe.favorite,
      equipment: recipe.equipment,
      cuisine: recipe.cuisine,
      tags: recipe.tags,
      ingredients: recipe.ingredients.map((ingredient) => ({
        ingredientId: ingredient.ingredientId,
        rawText: ingredient.rawText || ingredient.name,
        qty: ingredient.qty,
        unit: ingredient.unit,
        note: ingredient.note,
        optional: ingredient.optional,
      })),
      steps: [...recipe.steps].sort((a, b) => a.position - b.position).map((step) => ({ text: step.text, timerSec: step.timerSec })),
    },
    recipe.imageUrl,
  );
}

/** The import page hands the extracted draft over in the router state. */
function readImportState(state: unknown): ImportState | null {
  if (!state || typeof state !== 'object') return null;
  const { draft, warnings, method } = state as Partial<ImportState>;
  if (!draft || typeof draft !== 'object' || typeof draft.title !== 'string') return null;
  if (!Array.isArray(draft.ingredients) || !Array.isArray(draft.steps)) return null;
  return {
    draft: { ...EMPTY_INPUT, ...draft },
    warnings: Array.isArray(warnings) ? warnings.filter((warning): warning is string => typeof warning === 'string') : [],
    method: method === 'jsonld' || method === 'microdata' || method === 'kptncook' ? method : 'llm',
  };
}

// ------------------------------------------------------------------ validation
function issueMessage(issue: z.core.$ZodIssue): string {
  // Messages defined in the shared schema are already German.
  if (/Bitte|muss|ungültig/i.test(issue.message)) return issue.message;
  if (issue.code === 'too_small') {
    if (issue.origin === 'string') return 'Bitte ausfüllen.';
    return `Der Wert muss mindestens ${Number(issue.minimum).toLocaleString('de-DE')} sein.`;
  }
  if (issue.code === 'too_big') {
    const maximum = Number(issue.maximum).toLocaleString('de-DE');
    if (issue.origin === 'string') return `Höchstens ${maximum} Zeichen.`;
    if (issue.origin === 'array') return `Höchstens ${maximum} Einträge.`;
    return `Der Wert darf höchstens ${maximum} sein.`;
  }
  if (issue.code === 'invalid_type' && issue.expected === 'int') return 'Bitte eine ganze Zahl eingeben.';
  return 'Ungültige Eingabe.';
}

/** Turns the form values into the API input. `input` is null as long as anything is invalid. */
function buildRecipeInput(values: FormValues, resolve: ResolveIngredient): { input: RecipeInput | null; errors: Errors } {
  const errors: Errors = {};
  const number = (key: string, raw: string): number | null => {
    const parsed = parseDecimal(raw);
    if (parsed !== 'invalid') return parsed;
    errors[key] = 'Bitte eine Zahl eingeben, z. B. 1,5.';
    return null;
  };

  const servings = number('servings', values.servings);
  if (servings === null && !errors.servings) errors.servings = 'Bitte die Portionen angeben.';

  const ingredientKeys: number[] = [];
  const ingredients: RecipeInput['ingredients'] = [];
  for (const row of values.ingredients) {
    const name = row.name.trim();
    const note = row.note.trim();
    if (!name && !row.qty.trim() && !note) continue;
    if (!name) errors[`ing.${row.key}.name`] = 'Bitte die Zutat eintragen oder die Zeile entfernen.';
    ingredientKeys.push(row.key);
    ingredients.push({
      ingredientId: resolve(row)?.id ?? null,
      rawText: name,
      qty: number(`ing.${row.key}.qty`, row.qty),
      unit: row.unit || null,
      note: note || null,
      optional: row.optional,
    });
  }

  const stepKeys: number[] = [];
  const steps: RecipeInput['steps'] = [];
  for (const row of values.steps) {
    const text = row.text.trim();
    if (!text && !row.timerMin.trim()) continue;
    if (!text) errors[`step.${row.key}.text`] = 'Bitte den Schritt beschreiben oder die Zeile entfernen.';
    const minutes = number(`step.${row.key}.timer`, row.timerMin);
    if (minutes !== null && minutes > 1440) errors[`step.${row.key}.timer`] = 'Höchstens 1.440 Minuten.';
    stepKeys.push(row.key);
    steps.push({ text, timerSec: minutes ? Math.round(minutes * 60) : null });
  }

  const url = values.sourceUrl.trim();
  // "chefkoch.de/…" is what people type; the schema needs a full URL.
  const sourceUrl = url ? (/^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`) : null;
  // The shared schema accepts any URL scheme; a source link must be a web address.
  if (sourceUrl && !/^https?:\/\//i.test(sourceUrl)) errors.sourceUrl = 'Bitte eine gültige URL eingeben.';
  const candidate = {
    title: values.title,
    description: values.description.trim(),
    source: values.source,
    sourceRef: values.sourceRef.trim() || null,
    sourceUrl,
    imageKey: values.imageKey,
    servings,
    prepMin: number('prepMin', values.prepMin) ?? 0,
    cookMin: number('cookMin', values.cookMin) ?? 0,
    kcal: number('kcal', values.kcal),
    proteinG: number('proteinG', values.proteinG),
    carbsG: number('carbsG', values.carbsG),
    fatG: number('fatG', values.fatG),
    mealPrepFriendly: values.mealPrepFriendly,
    keepsDays: values.keepsDays,
    kidFriendly: values.kidFriendly,
    favorite: values.favorite,
    equipment: values.equipment,
    cuisine: values.cuisine || null,
    tags: values.tags,
    ingredients,
    steps,
  };

  const parsed = recipeInputSchema.safeParse(candidate);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const [head, index, leaf] = issue.path;
      let key = head === undefined ? 'form' : String(head);
      if (head === 'ingredients' && typeof index === 'number') {
        key = `ing.${ingredientKeys[index]}.${leaf === undefined || leaf === 'rawText' ? 'name' : String(leaf)}`;
      } else if (head === 'steps' && typeof index === 'number') {
        key = `step.${stepKeys[index]}.${leaf === 'timerSec' ? 'timer' : 'text'}`;
      }
      // Our own, more specific message for the same field wins.
      errors[key] ??= issueMessage(issue);
    }
  }
  return { input: parsed.success && Object.keys(errors).length === 0 ? parsed.data : null, errors };
}

const rowMessage = (errors: Errors, prefix: string) =>
  Object.entries(errors)
    .filter(([key]) => key.startsWith(prefix))
    .map(([key, message]) => {
      const label = ROW_LABELS[key.slice(prefix.length)];
      return label ? `${label}: ${message}` : message;
    })
    .join(' ');

// ------------------------------------------------------------------ pages
export function RecipeFormPage() {
  const { id } = useParams();
  return id ? <EditRecipe key={id} id={id} /> : <NewRecipe />;
}

function NewRecipe() {
  const location = useLocation();
  const imported = readImportState(location.state);
  const draft = imported?.draft ?? EMPTY_INPUT;
  return (
    <RecipeForm
      key={location.key}
      initial={() => valuesFromInput(draft, draft.imageKey ? imageUrlForKey(draft.imageKey) : null)}
      imported={imported}
    />
  );
}

function EditRecipe({ id }: { id: string }) {
  // Always start from fresh server data and never reset the form when the query refetches later.
  const recipe = useQuery({ queryKey: keys.recipe(id), queryFn: () => api.recipe(id), refetchOnMount: 'always' });
  const [initial, setInitial] = useState<{ values: FormValues; generated: boolean } | null>(null);
  if (!initial && recipe.data && (recipe.isFetchedAfterMount || recipe.fetchStatus === 'paused')) {
    setInitial({ values: valuesFromRecipe(recipe.data), generated: recipe.data.source === 'generated' });
  }

  if (initial) return <RecipeForm recipeId={id} initial={() => initial.values} imported={null} sourceLocked={initial.generated} />;
  return (
    <div className="page">
      {recipe.isError && !recipe.data ? (
        <Notice tone="error">{errorMessage(recipe.error)}</Notice>
      ) : (
        <PageLoader label="Rezept wird geladen …" />
      )}
    </div>
  );
}

function NumberField({
  label,
  value,
  onChange,
  error,
  hint,
  integer,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  hint?: string;
  integer?: boolean;
}) {
  return (
    <Field label={label} error={error} hint={hint}>
      {(field) => (
        <input
          {...field}
          className="input"
          type="text"
          inputMode={integer ? 'numeric' : 'decimal'}
          autoComplete="off"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Field>
  );
}

function RecipeForm({
  recipeId,
  initial,
  imported,
  sourceLocked = false,
}: {
  recipeId?: string;
  initial: () => FormValues;
  imported: ImportState | null;
  sourceLocked?: boolean;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const formRef = useRef<HTMLFormElement>(null);
  const datalistId = useId();
  const hintId = useId();

  const [values, setValues] = useState(initial);
  const [showErrors, setShowErrors] = useState(false);
  const [invalidSubmits, setInvalidSubmits] = useState(0);
  const [focusKey, setFocusKey] = useState<number | null>(null);
  const [customTag, setCustomTag] = useState('');
  const [pasteText, setPasteText] = useState('');

  const catalog = useQuery({ queryKey: keys.catalog, queryFn: () => api.catalog(), staleTime: 60 * 60_000 });
  const catalogIndex = useMemo(() => {
    const byName = new Map<string, CatalogItemDto>();
    const byId = new Map<string, CatalogItemDto>();
    for (const item of catalog.data ?? []) {
      byName.set(item.name.trim().toLowerCase(), item);
      byId.set(item.id, item);
    }
    return { byName, byId };
  }, [catalog.data]);

  const validation = useMemo(() => {
    const resolve: ResolveIngredient = (row) => {
      const name = row.name.trim();
      if (!name) return null;
      const exact = catalogIndex.byName.get(name.toLowerCase());
      if (exact) return exact;
      if (!row.mapped || row.mapped.forName !== name) return null;
      return { id: row.mapped.id, name: catalogIndex.byId.get(row.mapped.id)?.name ?? '' };
    };
    return { resolve, ...buildRecipeInput(values, resolve) };
  }, [values, catalogIndex]);
  const errors = showErrors ? validation.errors : {};
  const summaryErrors = Object.entries(errors).filter(
    ([key]) => !INLINE_FIELDS.has(key) && !key.startsWith('ing.') && !key.startsWith('step.'),
  );

  // After a failed submit, move to the first field that needs attention.
  useEffect(() => {
    if (invalidSubmits > 0) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [invalidSubmits]);

  const set = <K extends keyof FormValues>(key: K, value: FormValues[K]) => setValues((current) => ({ ...current, [key]: value }));
  const toggleIn = <T,>(list: readonly T[], item: T): T[] => (list.includes(item) ? list.filter((entry) => entry !== item) : [...list, item]);

  const updateIngredient = (key: number, patch: Partial<IngredientRow>) =>
    setValues((current) => ({ ...current, ingredients: current.ingredients.map((row) => (row.key === key ? { ...row, ...patch } : row)) }));
  const updateStep = (key: number, patch: Partial<StepRow>) =>
    setValues((current) => ({ ...current, steps: current.steps.map((row) => (row.key === key ? { ...row, ...patch } : row)) }));
  const moveStep = (index: number, delta: -1 | 1) =>
    setValues((current) => {
      const steps = [...current.steps];
      const row = steps[index];
      const other = steps[index + delta];
      if (!row || !other) return current;
      steps[index] = other;
      steps[index + delta] = row;
      return { ...current, steps };
    });

  const addIngredient = () => {
    const row = emptyIngredient();
    setFocusKey(row.key);
    setValues((current) => ({ ...current, ingredients: [...current.ingredients, row] }));
  };
  const addStep = () => {
    const row = emptyStep();
    setFocusKey(row.key);
    setValues((current) => ({ ...current, steps: [...current.steps, row] }));
  };

  const pastedLines = pasteText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const addPastedIngredients = () => {
    const rows = pastedLines
      .map((line) => parseIngredientLine(line))
      .filter((parsed) => parsed.name)
      .map(
        (parsed): IngredientRow => ({
          key: nextKey(),
          qty: numberToField(parsed.qty),
          unit: parsed.unit ?? '',
          name: parsed.name.slice(0, 200),
          note: (parsed.note ?? '').slice(0, 200),
          optional: false,
          mapped: null,
        }),
      );
    if (!rows.length) return;
    setValues((current) => ({
      ...current,
      ingredients: [...current.ingredients.filter((row) => row.name.trim() || row.qty.trim() || row.note.trim()), ...rows],
    }));
    setPasteText('');
    toast(rows.length === 1 ? '1 Zutat übernommen.' : `${rows.length} Zutaten übernommen.`);
  };

  const addCustomTag = () => {
    const tag = customTag.trim().slice(0, 40);
    if (!tag) return;
    const known = [...CARD_TAGS, ...values.tags].find((entry) => entry.toLowerCase() === tag.toLowerCase());
    const next = known ?? tag;
    if (!values.tags.includes(next)) {
      if (values.tags.length >= MAX_TAGS) {
        toast(`Höchstens ${MAX_TAGS} Tags pro Rezept.`, 'error');
        return;
      }
      set('tags', [...values.tags, next]);
    }
    setCustomTag('');
  };
  const toggleTag = (tag: string) => {
    if (!values.tags.includes(tag) && values.tags.length >= MAX_TAGS) {
      toast(`Höchstens ${MAX_TAGS} Tags pro Rezept.`, 'error');
      return;
    }
    set('tags', toggleIn(values.tags, tag));
  };
  const tagOptions = [...CARD_TAGS, ...values.tags.filter((tag) => !CARD_TAGS.some((known) => known === tag))];

  const upload = useMutation({
    mutationFn: async (file: File) => api.upload(await downscaleImage(file), 'recipe'),
    onSuccess: (result) => setValues((current) => ({ ...current, imageKey: result.key, imageUrl: result.url })),
  });

  const save = useMutation({
    mutationFn: (input: RecipeInput) => (recipeId ? api.updateRecipe(recipeId, input) : api.createRecipe(input)),
    onSuccess: ({ id }) => {
      void queryClient.invalidateQueries({ queryKey: ['recipes'] });
      void queryClient.invalidateQueries({ queryKey: keys.recipe(id) });
      if (recipeId) void queryClient.invalidateQueries({ queryKey: ['plan'] });
      toast(recipeId ? 'Rezept gespeichert.' : 'Rezept angelegt.');
      navigate(`/rezepte/${id}`, { replace: true });
    },
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (save.isPending || upload.isPending) return;
    if (!validation.input) {
      setShowErrors(true);
      setInvalidSubmits((count) => count + 1);
      return;
    }
    save.mutate(validation.input);
  };

  // Enter in a single-line field must not save a half-finished recipe.
  const onKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    const target = event.target;
    if (event.key === 'Enter' && target instanceof HTMLInputElement && target.type !== 'checkbox' && target.type !== 'file') {
      event.preventDefault();
    }
  };

  const cancel = () => {
    // "default" is the first history entry of this tab: there is nothing to go back to.
    if (location.key !== 'default') navigate(-1);
    else navigate(recipeId ? `/rezepte/${recipeId}` : '/rezepte');
  };

  const title = imported ? 'Import prüfen' : recipeId ? 'Rezept bearbeiten' : 'Rezept anlegen';

  return (
    <div className="page">
      <PageHeader
        title={title}
        subtitle={imported ? 'Fast geschafft – schau kurz drüber, ob alles richtig erkannt wurde.' : undefined}
      />

      {imported ? (
        <div className="mb-5 grid gap-3">
          <Notice tone="info">
            Bitte prüfe Zutaten, Mengen und Schritte – erst dann wird gespeichert.{' '}
            {imported.method === 'llm'
              ? 'Das Rezept wurde von der KI gelesen, dabei können sich Fehler einschleichen.'
              : imported.method === 'kptncook'
                ? 'Zutaten, Schritte und Nährwerte stammen direkt aus KptnCook.'
                : 'Die Daten stammen aus den strukturierten Rezeptangaben der Webseite.'}
          </Notice>
          {imported.warnings.map((warning, index) => (
            <Notice key={index} tone="warn">
              {warning}
            </Notice>
          ))}
        </div>
      ) : null}

      <form ref={formRef} noValidate onSubmit={onSubmit} onKeyDown={onKeyDown} className="grid gap-5">
        <Section title="Grunddaten">
          <div className="grid gap-4">
            <Field label="Titel *" error={errors.title}>
              {(field) => (
                <input
                  {...field}
                  className="input"
                  required
                  maxLength={140}
                  autoComplete="off"
                  value={values.title}
                  onChange={(event) => set('title', event.target.value)}
                />
              )}
            </Field>
            <Field label="Beschreibung" error={errors.description} hint="Ein, zwei Sätze, die Lust aufs Gericht machen.">
              {(field) => (
                <textarea
                  {...field}
                  className="input"
                  rows={2}
                  maxLength={600}
                  value={values.description}
                  onChange={(event) => set('description', event.target.value)}
                />
              )}
            </Field>

            <div className="grid gap-4 sm:grid-cols-3">
              <NumberField label="Portionen" value={values.servings} onChange={(value) => set('servings', value)} error={errors.servings} />
              <NumberField
                label="Vorbereitungszeit (Min)"
                integer
                value={values.prepMin}
                onChange={(value) => set('prepMin', value)}
                error={errors.prepMin}
              />
              <NumberField label="Kochzeit (Min)" integer value={values.cookMin} onChange={(value) => set('cookMin', value)} error={errors.cookMin} />
            </div>

            <div>
              <Field label="Foto" hint="Wird vor dem Hochladen automatisch verkleinert.">
                {(field) => (
                  <input
                    {...field}
                    type="file"
                    accept="image/*"
                    disabled={upload.isPending}
                    className="text-muted file:bg-forest-900 block w-full text-sm file:mr-3 file:min-h-11 file:cursor-pointer file:rounded-full file:border-0 file:px-4 file:font-semibold file:text-white"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      // Clearing the input lets the same file be picked again after an error.
                      event.target.value = '';
                      if (file) upload.mutate(file);
                    }}
                  />
                )}
              </Field>
              <div className="mt-3" aria-live="polite">
                {upload.isPending ? (
                  <p className="text-muted inline-flex items-center gap-2">
                    <Spinner size={18} /> Foto wird hochgeladen …
                  </p>
                ) : upload.isError ? (
                  <Notice tone="error">{upload.error instanceof ImageError ? upload.error.message : errorMessage(upload.error)}</Notice>
                ) : null}
              </div>
              {values.imageUrl ? (
                <div className="mt-3 flex flex-wrap items-end gap-3">
                  <img src={values.imageUrl} alt="Vorschau des Rezeptfotos" className="h-32 w-44 rounded-2xl object-cover" />
                  <Button
                    size="sm"
                    icon="trash"
                    disabled={upload.isPending}
                    onClick={() => setValues((current) => ({ ...current, imageKey: null, imageUrl: null }))}
                  >
                    Foto entfernen
                  </Button>
                </div>
              ) : null}
            </div>
          </div>
        </Section>

        <Section
          title="Zutaten"
          description={`Mengen für ${values.servings.trim() || '…'} Portionen. Zutaten aus dem Katalog bekommen Preis und Nährwerte.`}
        >
          <datalist id={datalistId}>
            {catalog.data?.map((item) => (
              <option key={item.id} value={item.name} />
            ))}
          </datalist>

          <ul className="grid gap-3">
            {values.ingredients.map((row, index) => {
              const prefix = `ing.${row.key}.`;
              const message = rowMessage(errors, prefix);
              const match = validation.resolve(row);
              const rowHintId = `${hintId}-ing-${row.key}`;
              return (
                <li key={row.key}>
                  <div role="group" aria-label={`Zutat ${index + 1}`} className="border-line rounded-2xl border p-3">
                    <div className="flex flex-wrap items-start gap-2">
                      <input
                        className="input w-20 shrink-0"
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        aria-label="Menge"
                        placeholder="Menge"
                        aria-invalid={errors[`${prefix}qty`] ? true : undefined}
                        aria-describedby={message ? rowHintId : undefined}
                        autoFocus={row.key === focusKey}
                        value={row.qty}
                        onChange={(event) => updateIngredient(row.key, { qty: event.target.value })}
                      />
                      <select
                        className="input min-w-0 flex-1 sm:w-32 sm:flex-none"
                        aria-label="Einheit"
                        value={row.unit}
                        onChange={(event) => updateIngredient(row.key, { unit: event.target.value as UnitKey | '' })}
                      >
                        <option value="">Einheit –</option>
                        {UNITS.map((unit) => (
                          <option key={unit.key} value={unit.key}>
                            {unit.label}
                          </option>
                        ))}
                      </select>
                      <input
                        className="input min-w-0 basis-full sm:flex-1 sm:basis-0"
                        type="text"
                        list={datalistId}
                        autoComplete="off"
                        maxLength={200}
                        aria-label="Zutat"
                        placeholder="Zutat"
                        aria-invalid={errors[`${prefix}name`] ? true : undefined}
                        aria-describedby={message || match ? rowHintId : undefined}
                        value={row.name}
                        onChange={(event) => updateIngredient(row.key, { name: event.target.value })}
                      />
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
                      <input
                        className="input min-w-0 flex-1 basis-40"
                        type="text"
                        autoComplete="off"
                        maxLength={200}
                        aria-label="Notiz"
                        placeholder="Notiz, z. B. gewürfelt"
                        aria-invalid={errors[`${prefix}note`] ? true : undefined}
                        value={row.note}
                        onChange={(event) => updateIngredient(row.key, { note: event.target.value })}
                      />
                      <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 font-semibold">
                        <input
                          type="checkbox"
                          className="h-5 w-5"
                          checked={row.optional}
                          onChange={(event) => updateIngredient(row.key, { optional: event.target.checked })}
                        />
                        optional
                      </label>
                      <IconButton
                        icon="trash"
                        label={`Zutat ${index + 1} entfernen`}
                        onClick={() => setValues((current) => ({ ...current, ingredients: current.ingredients.filter((r) => r.key !== row.key) }))}
                      />
                    </div>
                    {message || match ? (
                      <p id={rowHintId} className={cx('mt-1.5 text-sm', message ? 'text-danger' : 'text-forest-700 font-semibold')}>
                        {message ||
                          (match && match.name && match.name.toLowerCase() !== row.name.trim().toLowerCase()
                            ? `✓ erkannt als „${match.name}“`
                            : '✓ erkannt')}
                      </p>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
          {errors.ingredients ? <p className="text-danger mt-2 text-sm">{errors.ingredients}</p> : null}

          <div className="mt-3">
            <Button icon="plus" disabled={values.ingredients.length >= MAX_INGREDIENTS} onClick={addIngredient}>
              Zutat hinzufügen
            </Button>
          </div>

          <details className="border-line mt-4 rounded-2xl border">
            <summary className="flex min-h-11 cursor-pointer items-center px-4 font-semibold">Mehrere Zutaten einfügen</summary>
            <div className="grid gap-3 px-4 pb-4">
              <Field label="Zutatenliste" hint="Eine Zutat pro Zeile, z. B. „200 g Hähnchenbrust, gewürfelt“.">
                {(field) => (
                  <textarea {...field} className="input" rows={5} value={pasteText} onChange={(event) => setPasteText(event.target.value)} />
                )}
              </Field>
              <div>
                <Button icon="plus" disabled={!pastedLines.length} onClick={addPastedIngredients}>
                  {pastedLines.length > 1 ? `${pastedLines.length} Zeilen übernehmen` : 'Zeilen übernehmen'}
                </Button>
              </div>
            </div>
          </details>
        </Section>

        <Section title="Schritte" description="Ein Arbeitsschritt pro Feld – so funktioniert der Kochmodus am besten.">
          <ol className="grid gap-3">
            {values.steps.map((row, index) => {
              const prefix = `step.${row.key}.`;
              const message = rowMessage(errors, prefix);
              const rowHintId = `${hintId}-step-${row.key}`;
              return (
                <li key={row.key}>
                  <div role="group" aria-label={`Schritt ${index + 1}`} className="border-line flex gap-3 rounded-2xl border p-3">
                    <span
                      aria-hidden="true"
                      className="bg-forest-900 flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-bold text-white"
                    >
                      {index + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <textarea
                        className="input"
                        rows={3}
                        maxLength={2000}
                        aria-label="Beschreibung"
                        placeholder="Was ist zu tun?"
                        aria-invalid={errors[`${prefix}text`] ? true : undefined}
                        aria-describedby={message ? rowHintId : undefined}
                        autoFocus={row.key === focusKey}
                        value={row.text}
                        onChange={(event) => updateStep(row.key, { text: event.target.value })}
                      />
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <label className="inline-flex items-center gap-2 font-semibold">
                          Timer
                          <input
                            className="input w-20"
                            type="text"
                            inputMode="decimal"
                            autoComplete="off"
                            aria-invalid={errors[`${prefix}timer`] ? true : undefined}
                            aria-describedby={message ? rowHintId : undefined}
                            value={row.timerMin}
                            onChange={(event) => updateStep(row.key, { timerMin: event.target.value })}
                          />
                          Min
                        </label>
                        <div className="ml-auto flex gap-1">
                          <IconButton
                            icon="chevronLeft"
                            className="rotate-90"
                            label={`Schritt ${index + 1} nach oben`}
                            disabled={index === 0}
                            onClick={() => moveStep(index, -1)}
                          />
                          <IconButton
                            icon="chevronRight"
                            className="rotate-90"
                            label={`Schritt ${index + 1} nach unten`}
                            disabled={index === values.steps.length - 1}
                            onClick={() => moveStep(index, 1)}
                          />
                          <IconButton
                            icon="trash"
                            label={`Schritt ${index + 1} entfernen`}
                            onClick={() => setValues((current) => ({ ...current, steps: current.steps.filter((r) => r.key !== row.key) }))}
                          />
                        </div>
                      </div>
                      {message ? (
                        <p id={rowHintId} className="text-danger mt-1.5 text-sm">
                          {message}
                        </p>
                      ) : null}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
          {errors.steps ? <p className="text-danger mt-2 text-sm">{errors.steps}</p> : null}
          <div className="mt-3">
            <Button icon="plus" disabled={values.steps.length >= MAX_STEPS} onClick={addStep}>
              Schritt hinzufügen
            </Button>
          </div>
        </Section>

        <Section title="Einordnung" description="Hilft dem Planer, das Rezept an den richtigen Tagen vorzuschlagen.">
          <div className="grid gap-5">
            <Field label="Küche" className="sm:max-w-xs">
              {(field) => (
                <select {...field} className="input" value={values.cuisine} onChange={(event) => set('cuisine', event.target.value as CuisineKey | '')}>
                  <option value="">Keine Angabe</option>
                  {CUISINES.map((cuisine) => (
                    <option key={cuisine.key} value={cuisine.key}>
                      {cuisine.label}
                    </option>
                  ))}
                </select>
              )}
            </Field>

            <div role="group" aria-label="Geräte">
              <p className="label" aria-hidden="true">
                Geräte
              </p>
              <div className="flex flex-wrap gap-2">
                {EQUIPMENT.map((item) => (
                  <Chip
                    key={item.key}
                    emoji={item.emoji}
                    selected={values.equipment.includes(item.key)}
                    onToggle={() => set('equipment', toggleIn(values.equipment, item.key))}
                  >
                    {item.label}
                  </Chip>
                ))}
              </div>
            </div>

            <div>
              <div role="group" aria-label="Tags">
                <p className="label" aria-hidden="true">
                  Tags
                </p>
                <div className="flex flex-wrap gap-2">
                  {tagOptions.map((tag) => (
                    <Chip key={tag} selected={values.tags.includes(tag)} onToggle={() => toggleTag(tag)}>
                      {tag}
                    </Chip>
                  ))}
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-end gap-2">
                <Field label="Eigener Tag" className="min-w-0 flex-1 sm:max-w-xs">
                  {(field) => (
                    <input
                      {...field}
                      className="input"
                      maxLength={40}
                      autoComplete="off"
                      placeholder="z. B. Phase 2"
                      value={customTag}
                      onChange={(event) => setCustomTag(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key !== 'Enter') return;
                        event.preventDefault();
                        addCustomTag();
                      }}
                    />
                  )}
                </Field>
                <Button size="sm" icon="plus" disabled={!customTag.trim()} onClick={addCustomTag}>
                  Hinzufügen
                </Button>
              </div>
            </div>

            <div className="divide-line border-line grid divide-y border-t">
              <div className="py-2">
                <Toggle
                  label="Gut zum Vorkochen"
                  description="Lässt sich vorbereiten und aufwärmen."
                  checked={values.mealPrepFriendly}
                  onChange={(value) => set('mealPrepFriendly', value)}
                />
              </div>
              <div className="py-2">
                <Toggle label="Kinderfreundlich" checked={values.kidFriendly} onChange={(value) => set('kidFriendly', value)} />
              </div>
              <div className="py-2">
                <Toggle
                  label="Favorit"
                  description="Favoriten werden bei der Wochenplanung bevorzugt."
                  checked={values.favorite}
                  onChange={(value) => set('favorite', value)}
                />
              </div>
              <div className="flex min-h-11 flex-wrap items-center justify-between gap-3 py-2">
                <span className="font-semibold">Hält sich (Tage)</span>
                <Stepper label="Hält sich (Tage)" value={values.keepsDays} onChange={(value) => set('keepsDays', value)} min={1} max={7} />
              </div>
            </div>
          </div>
        </Section>

        <Section title="Nährwerte pro Portion (optional)" description="Leer lassen – dann schätzen wir die Werte aus den Zutaten.">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <NumberField label="Kalorien (kcal)" value={values.kcal} onChange={(value) => set('kcal', value)} error={errors.kcal} />
            <NumberField label="Eiweiß (g)" value={values.proteinG} onChange={(value) => set('proteinG', value)} error={errors.proteinG} />
            <NumberField label="Kohlenhydrate (g)" value={values.carbsG} onChange={(value) => set('carbsG', value)} error={errors.carbsG} />
            <NumberField label="Fett (g)" value={values.fatG} onChange={(value) => set('fatG', value)} error={errors.fatG} />
          </div>
        </Section>

        <Section title="Quelle" description="Importierte Rezepte sind nur für den privaten Gebrauch – die Quelle wird immer gespeichert.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Quelle" hint={sourceLocked ? 'Vom System vorgeschlagen – das lässt sich nicht ändern.' : undefined}>
              {(field) =>
                sourceLocked ? (
                  <input {...field} className="input bg-forest-50" readOnly value={labelOf(SOURCES, values.source)} />
                ) : (
                  <select {...field} className="input" value={values.source} onChange={(event) => set('source', event.target.value as SourceKey)}>
                    {EDITABLE_SOURCES.map((source) => (
                      <option key={source.key} value={source.key}>
                        {source.label}
                      </option>
                    ))}
                  </select>
                )
              }
            </Field>
            <Field label="Quellenangabe" hint="z. B. Buchtitel + Seite, Programm-Phase" error={errors.sourceRef}>
              {(field) => (
                <input
                  {...field}
                  className="input"
                  maxLength={200}
                  autoComplete="off"
                  value={values.sourceRef}
                  onChange={(event) => set('sourceRef', event.target.value)}
                />
              )}
            </Field>
            <Field label="Link" className="sm:col-span-2" error={errors.sourceUrl}>
              {(field) => (
                <input
                  {...field}
                  className="input"
                  type="url"
                  inputMode="url"
                  maxLength={1000}
                  autoComplete="off"
                  placeholder="https://…"
                  value={values.sourceUrl}
                  onChange={(event) => set('sourceUrl', event.target.value)}
                />
              )}
            </Field>
          </div>
        </Section>

        {/* Stays above the mobile tab bar (≈ 4rem plus safe area), which is fixed below `lg`. */}
        <div className="sticky bottom-[calc(4rem+max(0.5rem,env(safe-area-inset-bottom)))] z-30 lg:bottom-4">
          <div className="card grid gap-3 p-3">
            {showErrors && !validation.input ? (
              <Notice tone="error">
                Bitte prüfe die markierten Felder.
                {summaryErrors.length ? (
                  <ul className="mt-1 list-disc pl-5">
                    {summaryErrors.map(([key, message]) => (
                      <li key={key}>{SUMMARY_LABELS[key] ? `${SUMMARY_LABELS[key]}: ${message}` : message}</li>
                    ))}
                  </ul>
                ) : null}
              </Notice>
            ) : null}
            {save.isError ? <Notice tone="error">{errorMessage(save.error)}</Notice> : null}
            <div className="flex flex-wrap justify-end gap-2">
              <Button onClick={cancel} disabled={save.isPending}>
                Abbrechen
              </Button>
              <Button type="submit" variant="primary" icon="check" loading={save.isPending} disabled={upload.isPending}>
                {recipeId ? 'Speichern' : 'Rezept speichern'}
              </Button>
            </div>
          </div>
        </div>
      </form>
    </div>
  );
}
