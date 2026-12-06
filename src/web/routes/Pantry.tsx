import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { CATEGORIES } from '../../shared/domain';
import type { CatalogItemDto } from '../../shared/types';
import { Icon } from '../components/icons';
import { ShopTabs } from '../components/ShopTabs';
import { Button, Chip, EmptyState, Modal, Notice, PageHeader, PageLoader, useToast } from '../components/ui';
import { api, errorMessage, keys } from '../lib/api';

const SAVE_DELAY_MS = 700;

type SaveStatus = 'idle' | 'waiting' | 'saving' | 'saved' | 'error';

const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((id) => b.has(id));

export function PantryPage() {
  const catalog = useQuery({ queryKey: keys.catalog, queryFn: api.catalog, staleTime: 5 * 60_000 });
  const pantry = useQuery({ queryKey: keys.pantry, queryFn: api.pantry, refetchOnMount: 'always' });
  // The editor starts from the server's answer and always saves the whole selection, so it must
  // not start from a copy cached before this visit. Later refetch errors do not close it again.
  const [openedAt] = useState(() => Date.now());
  const savedIds = pantry.data && pantry.dataUpdatedAt >= openedAt ? pantry.data.ingredientIds : null;
  const error = pantry.error ?? catalog.error;

  return (
    <div className="page">
      <ShopTabs />
      <PageHeader
        title="Vorrat"
        subtitle="Was ihr immer zu Hause habt. Diese Basics setzen wir nie auf die Einkaufsliste."
      />
      {catalog.data && savedIds ? (
        catalog.data.length === 0 ? (
          <EmptyState icon="shaker" title="Der Zutatenkatalog ist noch leer">
            Sobald Zutaten vorhanden sind, könnt ihr hier euren Vorrat festlegen.
          </EmptyState>
        ) : (
          <PantryEditor catalog={catalog.data} savedIds={savedIds} />
        )
      ) : error ? (
        <Notice
          tone="error"
          action={
            <Button
              size="sm"
              onClick={() => {
                void catalog.refetch();
                void pantry.refetch();
              }}
            >
              Erneut versuchen
            </Button>
          }
        >
          {errorMessage(error)}
        </Notice>
      ) : (
        <PageLoader label="Vorrat lädt …" />
      )}
    </div>
  );
}

function PantryEditor({ catalog, savedIds }: { catalog: CatalogItemDto[]; savedIds: string[] }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const searchId = useId();
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set(savedIds));
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<SaveStatus>('idle');
  const [confirmReset, setConfirmReset] = useState(false);

  /** Newest selection that still has to reach the server. */
  const unsaved = useRef<string[] | null>(null);
  const timer = useRef<number | null>(null);
  const saving = useRef(false);

  const save = useCallback(async () => {
    // One request at a time: a running save picks up newer selections itself.
    if (saving.current || !unsaved.current) return;
    saving.current = true;
    setStatus('saving');
    try {
      while (unsaved.current) {
        const ids: string[] = unsaved.current;
        const result = await api.setPantry(ids);
        if (unsaved.current === ids) unsaved.current = null;
        queryClient.setQueryData(keys.pantry, result);
      }
      setStatus('saved');
      void queryClient.invalidateQueries({ queryKey: ['shopping'] });
      void queryClient.invalidateQueries({ queryKey: ['plan'] });
      void queryClient.invalidateQueries({ queryKey: keys.pantry });
    } catch (error) {
      setStatus('error');
      toast(errorMessage(error), 'error');
    } finally {
      saving.current = false;
    }
  }, [queryClient, toast]);

  const change = (next: ReadonlySet<string>) => {
    setSelected(next);
    unsaved.current = [...next];
    setStatus('waiting');
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      void save();
    }, SAVE_DELAY_MS);
  };

  // Leaving the page within the debounce window must not lose the last change.
  useEffect(
    () => () => {
      if (timer.current === null) return;
      window.clearTimeout(timer.current);
      timer.current = null;
      void save();
    },
    [save],
  );

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    change(next);
  };

  const defaults = useMemo(() => new Set(catalog.filter((item) => item.pantryDefault).map((item) => item.id)), [catalog]);
  const isDefault = sameSet(selected, defaults);

  const needle = search.trim().toLocaleLowerCase('de');
  const groups = useMemo(
    () =>
      CATEGORIES.map((category) => {
        const all = catalog.filter((item) => item.category === category.key);
        const items = all
          .filter((item) => !needle || item.name.toLocaleLowerCase('de').includes(needle))
          .sort((a, b) => a.name.localeCompare(b.name, 'de'));
        return { ...category, all, items };
      }).filter((group) => group.items.length > 0),
    [catalog, needle],
  );

  return (
    <>
      <div className="bg-white/95 sticky top-0 z-10 -mx-4 mb-4 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="relative min-w-0 flex-1 basis-64">
            <label htmlFor={searchId} className="sr-only">
              Zutat suchen
            </label>
            <Icon name="search" size={18} className="text-muted pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2" />
            <input
              id={searchId}
              type="search"
              className="input pl-10"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Zutat suchen, z. B. Olivenöl"
              autoComplete="off"
              enterKeyHint="search"
            />
          </div>
          <div className="flex flex-1 basis-56 flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <p className="font-semibold">
              <span className="tabular-nums">{selected.size}</span> {selected.size === 1 ? 'Zutat' : 'Zutaten'} immer vorrätig
            </p>
            <p role="status" aria-live="polite" className="text-muted inline-flex min-h-6 items-center gap-1.5 text-sm">
              {status === 'waiting' || status === 'saving' ? (
                'Wird gespeichert …'
              ) : status === 'saved' ? (
                <>
                  <Icon name="check" size={15} />
                  Gespeichert
                </>
              ) : status === 'error' ? (
                <span className="text-danger font-semibold">Nicht gespeichert</span>
              ) : null}
            </p>
          </div>
        </div>
        {status === 'error' ? (
          <div className="mt-2">
            <Button size="sm" icon="refresh" onClick={() => void save()}>
              Speichern erneut versuchen
            </Button>
          </div>
        ) : null}
      </div>

      <div className="flex flex-col gap-4">
        {groups.length === 0 ? (
          <div className="card text-muted px-5 py-8 text-center" role="status">
            Keine Zutat gefunden für „{search.trim()}“.
          </div>
        ) : null}

        {groups.map((group) => {
          const count = group.all.filter((item) => selected.has(item.id)).length;
          return (
            <section key={group.key} className="card p-4 sm:p-5" aria-labelledby={`vorrat-${group.key}`}>
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3">
                <h2 id={`vorrat-${group.key}`} className="flex items-center gap-2 text-lg">
                  <Icon name={group.icon} size={20} className="text-forest-700" />
                  {group.label}
                </h2>
                <span className="text-muted text-sm font-semibold">
                  {count} von {group.all.length} vorrätig
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {group.items.map((item) => (
                  <Chip key={item.id} selected={selected.has(item.id)} onToggle={() => toggle(item.id)}>
                    {item.name}
                  </Chip>
                ))}
              </div>
            </section>
          );
        })}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-muted max-w-xl text-sm">
            Der Standard enthält übliche Basics wie Salz, Öl und Gewürze. Änderungen wirken sich auf eure Einkaufslisten aus.
          </p>
          <Button icon="refresh" disabled={isDefault} onClick={() => setConfirmReset(true)}>
            Standard wiederherstellen
          </Button>
        </div>
      </div>

      <Modal
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        title="Standard wiederherstellen?"
        footer={
          <>
            <Button onClick={() => setConfirmReset(false)}>Abbrechen</Button>
            <Button
              variant="dark"
              onClick={() => {
                change(new Set(defaults));
                setConfirmReset(false);
                toast('Der Standard-Vorrat ist wiederhergestellt.');
              }}
            >
              Wiederherstellen
            </Button>
          </>
        }
      >
        <p>
          Eure Auswahl wird durch den Standard-Vorrat ersetzt ({defaults.size} {defaults.size === 1 ? 'Zutat' : 'Zutaten'}). Alles, was ihr selbst
          ergänzt oder abgewählt habt, geht dabei verloren.
        </p>
      </Modal>
    </>
  );
}
