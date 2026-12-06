import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { CARD_TAGS, EQUIPMENT, SOURCES } from '../../shared/domain';
import { Icon, type IconName } from '../components/icons';
import { RecipeCard } from '../components/recipe';
import { Button, Chip, EmptyState, Field, Notice, PageHeader, PageLoader, cx, useToast } from '../components/ui';
import { api, errorMessage, keys, type RecipeFilters } from '../lib/api';

type Tab = 'library' | 'suggested';

const TABS: readonly { key: Tab; label: string }[] = [
  { key: 'library', label: 'Bibliothek' },
  { key: 'suggested', label: 'Neuvorschläge' },
];
const PANEL_ID = 'rezepte-panel';
const LIBRARY_SOURCES = SOURCES.filter((source) => source.key !== 'generated');
const TIME_OPTIONS = [15, 30, 45, 60];

const LINK_VARIANTS = {
  primary: 'bg-accent text-forest-950 hover:bg-accent-strong',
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

function SegmentTabs({ value, onChange }: { value: Tab; onChange: (tab: Tab) => void }) {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const delta = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!delta) return;
    event.preventDefault();
    const index = TABS.findIndex((tab) => tab.key === value);
    const next = TABS[(index + delta + TABS.length) % TABS.length];
    if (!next) return;
    onChange(next.key);
    document.getElementById(`${PANEL_ID}-tab-${next.key}`)?.focus();
  };
  return (
    <div role="tablist" aria-label="Ansicht" onKeyDown={onKeyDown} className="bg-forest-100 inline-flex rounded-full p-1">
      {TABS.map((tab) => {
        const selected = tab.key === value;
        return (
          <button
            key={tab.key}
            id={`${PANEL_ID}-tab-${tab.key}`}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={PANEL_ID}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab.key)}
            className={cx(
              'inline-flex min-h-11 items-center gap-2 rounded-full px-4 font-semibold transition-colors sm:px-5',
              selected ? 'bg-forest-900 text-white' : 'text-forest-900 hover:bg-forest-200',
            )}
          >
            {tab.key === 'suggested' ? <Icon name="sparkle" size={16} /> : null}
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

export function RecipesPage() {
  const [params, setParams] = useSearchParams();
  const toast = useToast();
  const queryClient = useQueryClient();

  // Tab and filters live in the URL, so coming back from a recipe restores the same list.
  const tab: Tab = params.get('ansicht') === 'neu' ? 'suggested' : 'library';
  const isLibrary = tab === 'library';
  const q = params.get('q') ?? '';
  const source = LIBRARY_SOURCES.find((s) => s.key === params.get('quelle'))?.key;
  const tag = params.get('tag')?.slice(0, 40) || undefined;
  const maxTime = TIME_OPTIONS.find((minutes) => String(minutes) === params.get('zeit'));
  const equipment = EQUIPMENT.find((e) => e.key === params.get('geraet'))?.key;
  const favorite = params.get('favoriten') === '1';

  const setParam = useCallback(
    (name: string, value: string | null) => {
      setParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          if (value) next.set(name, value);
          else next.delete(name);
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const [search, setSearch] = useState(q);
  useEffect(() => {
    const value = search.trim().slice(0, 100);
    if (value === q) return;
    const handle = window.setTimeout(() => setParam('q', value || null), 300);
    return () => window.clearTimeout(handle);
  }, [search, q, setParam]);

  const filters: RecipeFilters = {
    status: tab,
    q: q || undefined,
    // Suggestions all share the source "generated" and are never favourites.
    source: isLibrary ? source : undefined,
    tag,
    maxTime,
    equipment,
    favorite: isLibrary && favorite ? true : undefined,
  };
  const filtersActive = Boolean(filters.q || filters.source || tag || maxTime || equipment || filters.favorite);

  const recipes = useQuery({
    queryKey: keys.recipes(filters),
    queryFn: () => api.recipes(filters),
    // Keep the previous result visible while a filter changes, but never across tabs.
    placeholderData: (previous, previousQuery) => (previousQuery?.queryKey[1].status === tab ? previous : undefined),
  });

  const generate = useMutation({
    mutationFn: () => api.generateSuggestions(),
    onSuccess: (result) => {
      if (result.message) toast(result.message, 'info');
      else if (result.created === 0) toast('Gerade konnten keine neuen Vorschläge erstellt werden.', 'info');
      else toast(result.created === 1 ? '1 neuer Vorschlag ist da.' : `${result.created} neue Vorschläge sind da.`);
      return queryClient.invalidateQueries({ queryKey: ['recipes'] });
    },
    onError: (error) => toast(errorMessage(error), 'error'),
  });

  const resetFilters = () => {
    setSearch('');
    setParams(isLibrary ? {} : { ansicht: 'neu' }, { replace: true });
  };

  const generateButton = (
    <Button variant="dark" icon="sparkle" loading={generate.isPending} onClick={() => generate.mutate()}>
      Neue Vorschläge generieren
    </Button>
  );
  const count = recipes.data?.length ?? 0;

  return (
    <div className="page">
      <PageHeader
        title="Rezepte"
        subtitle="Eure Favoriten und neue Ideen für die Woche."
        actions={
          <>
            <ButtonLink to="/rezepte/import" icon="upload">
              Importieren
            </ButtonLink>
            <ButtonLink to="/rezepte/neu" variant="primary" icon="plus">
              Rezept anlegen
            </ButtonLink>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <SegmentTabs value={tab} onChange={(next) => setParam('ansicht', next === 'suggested' ? 'neu' : null)} />
        {isLibrary ? null : generateButton}
      </div>

      <div role="tabpanel" id={PANEL_ID} aria-labelledby={`${PANEL_ID}-tab-${tab}`}>
        <form role="search" className="card mb-4 p-4" onSubmit={(event) => event.preventDefault()}>
          <Field label="Suche">
            {(field) => (
              <div className="relative">
                <Icon name="search" size={18} className="text-muted pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2" />
                <input
                  {...field}
                  type="search"
                  className="input pl-10"
                  placeholder="Titel, Zutat oder Tag …"
                  maxLength={100}
                  autoComplete="off"
                  enterKeyHint="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>
            )}
          </Field>

          <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
            {isLibrary ? (
              <Field label="Quelle">
                {(field) => (
                  <select {...field} className="input" value={source ?? ''} onChange={(event) => setParam('quelle', event.target.value || null)}>
                    <option value="">Alle Quellen</option>
                    {LIBRARY_SOURCES.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
            ) : null}
            <Field label="Tag">
              {(field) => (
                <select {...field} className="input" value={tag ?? ''} onChange={(event) => setParam('tag', event.target.value || null)}>
                  <option value="">Alle Tags</option>
                  {CARD_TAGS.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                  {tag && !CARD_TAGS.some((t) => t === tag) ? <option value={tag}>{tag}</option> : null}
                </select>
              )}
            </Field>
            <Field label="Max. Zeit">
              {(field) => (
                <select {...field} className="input" value={maxTime ?? ''} onChange={(event) => setParam('zeit', event.target.value || null)}>
                  <option value="">Egal</option>
                  {TIME_OPTIONS.map((minutes) => (
                    <option key={minutes} value={minutes}>
                      bis {minutes} Min
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Gerät">
              {(field) => (
                <select {...field} className="input" value={equipment ?? ''} onChange={(event) => setParam('geraet', event.target.value || null)}>
                  <option value="">Alle Geräte</option>
                  {EQUIPMENT.map((e) => (
                    <option key={e.key} value={e.key}>
                      {e.label}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>

          {isLibrary || filtersActive ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {isLibrary ? (
                <Chip selected={favorite} onToggle={() => setParam('favoriten', favorite ? null : '1')} icon="star">
                  Nur Favoriten
                </Chip>
              ) : null}
              {filtersActive ? (
                <Button variant="ghost" size="sm" icon="x" onClick={resetFilters}>
                  Filter zurücksetzen
                </Button>
              ) : null}
            </div>
          ) : null}
        </form>

        {recipes.isPending ? (
          <PageLoader label="Rezepte werden geladen …" />
        ) : recipes.isError ? (
          <Notice
            tone="error"
            action={
              <Button size="sm" onClick={() => void recipes.refetch()}>
                Erneut versuchen
              </Button>
            }
          >
            {errorMessage(recipes.error)}
          </Notice>
        ) : count === 0 ? (
          filtersActive ? (
            <EmptyState
              icon="search"
              title="Nichts gefunden"
              action={
                <Button icon="x" onClick={resetFilters}>
                  Filter zurücksetzen
                </Button>
              }
            >
              Zu dieser Suche gibt es keine Rezepte. Probiere einen anderen Begriff oder nimm Filter heraus.
            </EmptyState>
          ) : isLibrary ? (
            <EmptyState
              icon="book"
              title="Eure Bibliothek ist noch leer"
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <ButtonLink to="/rezepte/import" variant="primary" icon="upload">
                    Favoriten importieren
                  </ButtonLink>
                  <ButtonLink to="/rezepte/neu" icon="plus">
                    Eigenes Rezept anlegen
                  </ButtonLink>
                </div>
              }
            >
              Rezepte kommen hierher, indem ihr eure Favoriten importiert – per Link, Text oder Foto aus KptnCook, Instagram, Size
              Zero oder dem Kochbuch – oder eigene Rezepte anlegt.
            </EmptyState>
          ) : (
            <EmptyState icon="sparkle" title="Noch keine Neuvorschläge" action={generateButton}>
              Lasst euch neue Gerichte vorschlagen, die zu eurem Geschmack und euren Vorlieben passen.
            </EmptyState>
          )
        ) : (
          <>
            <p className="text-muted mb-3 text-sm" aria-live="polite">
              {count === 1 ? '1 Rezept' : `${count} Rezepte`}
              {filtersActive ? ' gefunden' : ''}
            </p>
            <ul
              aria-busy={recipes.isPlaceholderData || undefined}
              className={cx(
                'grid gap-4 transition-opacity sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4',
                recipes.isPlaceholderData && 'opacity-60',
              )}
            >
              {recipes.data.map((recipe) => (
                <li key={recipe.id}>
                  <RecipeCard recipe={recipe} to={`/rezepte/${recipe.id}`} />
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
