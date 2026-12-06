import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { CATEGORIES, UNITS, type CategoryKey, type UnitKey } from '../../shared/domain';
import type { BringStatusDto, ShoppingItemDto, ShoppingListDto } from '../../shared/types';
import { formatCents } from '../../shared/units';
import { Icon } from '../components/icons';
import { ShopTabs } from '../components/ShopTabs';
import { Badge, Button, cx, EmptyState, Field, IconButton, Notice, PageHeader, PageLoader, useToast } from '../components/ui';
import { api, errorMessage, keys } from '../lib/api';
import { defaultPlanWeek, isWeekStart, WeekNav } from '../lib/week';

interface ListData {
  list: ShoppingListDto | null;
}
type Checked = ShoppingItemDto['checked'];

/** The client pushes changes to Bring! this long after the last one (CLAUDE.md §8.2). */
const AUTO_SYNC_DELAY_MS = 30_000;
const ITEM_MUTATION_KEY = ['shopping-item'] as const;

const LINK_BUTTON = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-5 font-semibold transition-colors';
const LINK_BUTTON_PRIMARY = `${LINK_BUTTON} bg-accent text-forest-950 hover:bg-accent-strong`;
const LINK_BUTTON_SECONDARY = `${LINK_BUTTON} border-line text-ink border bg-white hover:bg-forest-50`;

const CATEGORY_KEYS: ReadonlySet<string> = new Set(CATEGORIES.map((category) => category.key));
const categoryOf = (item: ShoppingItemDto): CategoryKey => (CATEGORY_KEYS.has(item.category) ? item.category : 'other');
const byName = (a: ShoppingItemDto, b: ShoppingItemDto) => a.name.localeCompare(b.name, 'de');

function mapItems(data: ListData | undefined, map: (items: ShoppingItemDto[]) => ShoppingItemDto[]): ListData | undefined {
  if (!data?.list) return data;
  const items = map(data.list.items);
  // Same rule as the server: what is already at home does not count towards the estimate.
  const totalCostCents = items.reduce((sum, item) => (item.checked === 2 ? sum : sum + item.costCents), 0);
  return { list: { ...data.list, items, totalCostCents } };
}

const withChecked = (id: string, checked: Checked) => (items: ShoppingItemDto[]) =>
  items.map((item) => (item.id === id ? { ...item, checked } : item));

/** "14:02" for today, otherwise "3. Dez., 14:02". */
function formatSyncTime(timestamp: number): string {
  const date = new Date(timestamp);
  const time = date.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  if (date.toDateString() === new Date().toDateString()) return time;
  return `am ${date.toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })}, ${time}`;
}

export function ShoppingPage() {
  const params = useParams();
  const navigate = useNavigate();
  const weekStart = isWeekStart(params.weekStart) ? params.weekStart : defaultPlanWeek();
  const query = useQuery({ queryKey: keys.shopping(weekStart), queryFn: () => api.shopping(weekStart) });

  const list = query.data?.list ?? null;
  const toBuy = list ? list.items.filter((item) => item.checked !== 2) : [];
  const done = toBuy.filter((item) => item.checked === 1).length;

  return (
    <div className="page">
      <ShopTabs />
      <PageHeader
        title="Einkaufsliste"
        subtitle={
          list ? (
            <>
              {done} von {toBuy.length} erledigt <span aria-hidden="true">·</span> geschätzt ca. {formatCents(list.totalCostCents)}
            </>
          ) : undefined
        }
        actions={<WeekNav weekStart={weekStart} onChange={(week) => navigate(`/einkauf/${week}`)} />}
      />

      {query.data ? (
        list ? (
          <>
            <div className="bg-forest-100 mb-5 h-2 overflow-hidden rounded-full" aria-hidden="true">
              <div
                className="bg-forest-700 h-full rounded-full transition-[width]"
                style={{ width: `${toBuy.length ? (done / toBuy.length) * 100 : 0}%` }}
              />
            </div>
            <ShoppingList key={weekStart} weekStart={weekStart} list={list} />
          </>
        ) : (
          <EmptyState
            icon="cart"
            title="Für diese Woche gibt es noch keinen Plan"
            action={
              <Link to={`/woche/${weekStart}`} className={LINK_BUTTON_PRIMARY}>
                <Icon name="calendar" size={18} />
                Zur Wochenplanung
              </Link>
            }
          >
            Sobald ihr die Woche geplant habt, schreiben wir die Einkaufsliste automatisch.
          </EmptyState>
        )
      ) : query.isPending ? (
        <PageLoader label="Einkaufsliste lädt …" />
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

function ShoppingList({ weekStart, list }: { weekStart: string; list: ShoppingListDto }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const queryKey = keys.shopping(weekStart);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  // Auto-sync starts with "Plan bestätigen"; a draft is only sent on request.
  const autoSync = list.planStatus === 'confirmed' && list.bring.connected && !!list.bring.listUuid && list.bring.autoSync;
  const syncTimer = useRef<number | null>(null);
  const mounted = useRef(false);
  const [syncScheduled, setSyncScheduled] = useState(false);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey });
    // The week view shows the number of open items.
    void queryClient.invalidateQueries({ queryKey: keys.plan(weekStart) });
  };

  const sync = useMutation({
    mutationFn: (_trigger: 'manual' | 'auto') => api.bringSync(weekStart),
    onSuccess: ({ result, status }, trigger) => {
      queryClient.setQueryData<ListData>(queryKey, (data) => (data?.list ? { list: { ...data.list, bring: status } } : data));
      // The automatic sync stays quiet when it worked; the status line in the panel reports it.
      if (!result.ok) toast(result.message, 'error');
      else if (trigger === 'manual') toast(result.message);
    },
    onError: (error) => toast(errorMessage(error), 'error'),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey });
      void queryClient.invalidateQueries({ queryKey: keys.bring });
    },
  });
  const { mutate: runSync } = sync;

  const cancelScheduledSync = () => {
    if (syncTimer.current !== null) window.clearTimeout(syncTimer.current);
    syncTimer.current = null;
    setSyncScheduled(false);
  };

  /** Call after every change made on this page: one sync, 30 s after the last change. */
  const scheduleSync = () => {
    // A change can finish saving after the page was left; that must not start a timer any more.
    if (!autoSync || !mounted.current) return;
    if (syncTimer.current !== null) window.clearTimeout(syncTimer.current);
    syncTimer.current = window.setTimeout(() => {
      syncTimer.current = null;
      setSyncScheduled(false);
      runSync('auto');
    }, AUTO_SYNC_DELAY_MS);
    setSyncScheduled(true);
  };

  // Leaving the page or switching the week (this component is keyed by week) cancels the timer.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (syncTimer.current !== null) window.clearTimeout(syncTimer.current);
      syncTimer.current = null;
    };
  }, []);

  const patch = useMutation({
    mutationKey: ITEM_MUTATION_KEY,
    mutationFn: ({ item, checked, pantry }: { item: ShoppingItemDto; checked: Checked; pantry?: boolean }) =>
      api.patchShoppingItem(item.id, pantry ? { checked, pantry } : { checked }),
    onMutate: async ({ item, checked }) => {
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData<ListData>(queryKey, (data) => mapItems(data, withChecked(item.id, checked)));
      return { previous: item.checked };
    },
    onError: (error, { item }, context) => {
      if (context) queryClient.setQueryData<ListData>(queryKey, (data) => mapItems(data, withChecked(item.id, context.previous)));
      toast(errorMessage(error), 'error');
    },
    onSuccess: (_result, { item, checked, pantry }) => {
      scheduleSync();
      if (pantry) {
        toast(`${item.name} ist jetzt immer vorrätig und kommt künftig nicht mehr auf die Liste.`);
        void queryClient.invalidateQueries({ queryKey: keys.pantry });
        void queryClient.invalidateQueries({ queryKey: ['plan'] });
      } else if (checked === 2) {
        toast(`${item.name} liegt jetzt unter „Habe ich schon“.`);
      } else if (item.checked === 2) {
        toast(`${item.name} steht wieder auf der Liste.`);
      }
    },
    onSettled: () => {
      // Refetch only after the last pending change, so an older answer cannot undo newer ticks.
      if (queryClient.isMutating({ mutationKey: ITEM_MUTATION_KEY }) === 1) refresh();
    },
  });

  const remove = useMutation({
    mutationFn: (item: ShoppingItemDto) => api.deleteShoppingItem(item.id),
    onSuccess: (_result, item) => {
      queryClient.setQueryData<ListData>(queryKey, (data) => mapItems(data, (items) => items.filter((i) => i.id !== item.id)));
      toast(`${item.name} entfernt.`);
      scheduleSync();
    },
    onError: (error) => toast(errorMessage(error), 'error'),
    onSettled: refresh,
  });

  const { groups, stocked, openCount, total } = useMemo(() => {
    const active = list.items.filter((item) => item.checked !== 2);
    return {
      groups: CATEGORIES.map((category) => {
        const items = active.filter((item) => categoryOf(item) === category.key).sort(byName);
        const open = items.filter((item) => item.checked === 0);
        return { ...category, open: open.length, items: [...open, ...items.filter((item) => item.checked === 1)] };
      }).filter((group) => group.items.length > 0),
      stocked: list.items.filter((item) => item.checked === 2).sort(byName),
      openCount: active.filter((item) => item.checked === 0).length,
      total: active.length,
    };
  }, [list.items]);

  const setChecked = (item: ShoppingItemDto, checked: Checked, pantry?: boolean) => {
    setMenuFor(null);
    patch.mutate({ item, checked, pantry });
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_19rem] lg:items-start">
      <div className="lg:sticky lg:top-5 lg:col-start-2 lg:row-start-1">
        <BringPanel
          weekStart={weekStart}
          bring={list.bring}
          syncScheduled={syncScheduled}
          syncing={sync.isPending}
          onSync={() => {
            cancelScheduledSync();
            runSync('manual');
          }}
        />
      </div>

      <div className="flex min-w-0 flex-col gap-4 lg:col-start-1 lg:row-start-1">
        <div>
          <Button size="sm" icon={adding ? 'x' : 'plus'} aria-expanded={adding} onClick={() => setAdding((open) => !open)}>
            {adding ? 'Formular schließen' : 'Eigenen Artikel hinzufügen'}
          </Button>
          {adding ? (
            <AddItemForm
              weekStart={weekStart}
              onAdded={(data) => {
                queryClient.setQueryData<ListData>(queryKey, data);
                void queryClient.invalidateQueries({ queryKey: keys.plan(weekStart) });
                scheduleSync();
              }}
            />
          ) : null}
        </div>

        {total === 0 ? (
          <EmptyState icon="cart" title="Hier steht noch nichts">
            {stocked.length > 0
              ? 'Alles für diese Woche habt ihr schon zu Hause.'
              : 'Für die geplanten Gerichte müsst ihr nichts einkaufen. Eigene Artikel könnt ihr oben hinzufügen.'}
          </EmptyState>
        ) : openCount === 0 ? (
          <Notice tone="success">Alles erledigt – der Einkauf für diese Woche ist geschafft.</Notice>
        ) : null}

        {groups.map((group) => (
          <section key={group.key} className="card px-4 pt-4 pb-1 sm:px-5" aria-labelledby={`einkauf-${group.key}`}>
            <div className="mb-1 flex items-center justify-between gap-3">
              <h2 id={`einkauf-${group.key}`} className="flex items-center gap-2 text-lg">
                <Icon name={group.icon} size={20} className="text-forest-700" />
                {group.label}
              </h2>
              <span className="text-muted inline-flex items-center gap-1 text-sm font-semibold whitespace-nowrap">
                {group.open > 0 ? (
                  `${group.open} offen`
                ) : (
                  <>
                    <Icon name="check" size={15} /> erledigt
                  </>
                )}
              </span>
            </div>
            <ul>
              {group.items.map((item) => (
                <ItemRow
                  key={item.id}
                  item={item}
                  menuOpen={menuFor === item.id}
                  onMenu={(open) => setMenuFor(open ? item.id : null)}
                  onChecked={(checked, pantry) => setChecked(item, checked, pantry)}
                  onDelete={() => remove.mutate(item)}
                  deleting={remove.isPending && remove.variables?.id === item.id}
                />
              ))}
            </ul>
          </section>
        ))}

        {stocked.length > 0 ? (
          <details className="card group">
            <summary className="flex min-h-14 cursor-pointer list-none items-center gap-2 px-4 font-bold sm:px-5 [&::-webkit-details-marker]:hidden">
              <Icon name="chevronRight" size={18} className="transition-transform group-open:rotate-90" />
              Habe ich schon
              <Badge>{stocked.length}</Badge>
            </summary>
            <ul className="px-4 pb-1 sm:px-5">
              {stocked.map((item) => (
                <li key={item.id} className="border-line flex min-h-14 items-center justify-between gap-3 border-t py-1.5">
                  <span className="min-w-0">
                    <span className="font-semibold">{item.name}</span>
                    {item.amount ? <span className="text-muted ml-2 text-sm whitespace-nowrap">{item.amount}</span> : null}
                  </span>
                  <Button size="sm" variant="ghost" className="shrink-0" aria-label={`${item.name} doch kaufen`} onClick={() => setChecked(item, 0)}>
                    Doch kaufen
                  </Button>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>
    </div>
  );
}

function ItemRow({
  item,
  menuOpen,
  onMenu,
  onChecked,
  onDelete,
  deleting,
}: {
  item: ShoppingItemDto;
  menuOpen: boolean;
  onMenu: (open: boolean) => void;
  onChecked: (checked: Checked, pantry?: boolean) => void;
  onDelete: () => void;
  deleting: boolean;
}) {
  const id = useId();
  const bought = item.checked === 1;
  const checkbox = useRef<HTMLInputElement>(null);
  const keepFocus = useRef(false);

  // Ticking moves the row within its group, which makes the browser drop the focus.
  // Give it back to keyboard users so they do not lose their place in the list.
  useEffect(() => {
    if (!keepFocus.current) return;
    keepFocus.current = false;
    if (document.activeElement !== checkbox.current) checkbox.current?.focus();
  }, [item.checked]);

  return (
    <li
      className="border-line border-t"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !menuOpen) return;
        onMenu(false);
        document.getElementById(`${id}-toggle`)?.focus();
      }}
    >
      <div className="flex items-center gap-1">
        <label className="flex min-h-14 min-w-0 flex-1 cursor-pointer items-center gap-3 py-2">
          <input
            ref={checkbox}
            type="checkbox"
            className="h-7 w-7 shrink-0 cursor-pointer"
            checked={bought}
            onChange={(event) => {
              keepFocus.current = event.currentTarget.matches(':focus-visible');
              onChecked(event.currentTarget.checked ? 1 : 0);
            }}
          />
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-x-2">
              <span className={cx('font-semibold', bought && 'text-muted line-through')}>{item.name}</span>
              {item.amount ? <span className={cx('text-sm whitespace-nowrap', bought ? 'text-muted line-through' : 'text-forest-800')}>{item.amount}</span> : null}
              {bought ? <Icon name="check" size={16} strokeWidth={3} className="text-forest-700 shrink-0" /> : null}
            </span>
            {item.recipeTitles.length > 0 ? (
              <span className="text-muted block truncate text-sm">für {item.recipeTitles.join(', ')}</span>
            ) : item.manual ? (
              <span className="text-muted block text-sm">selbst hinzugefügt</span>
            ) : null}
          </span>
        </label>
        <IconButton
          id={`${id}-toggle`}
          icon="more"
          label={`Weitere Aktionen für ${item.name}`}
          aria-expanded={menuOpen}
          aria-controls={menuOpen ? `${id}-menu` : undefined}
          onClick={() => onMenu(!menuOpen)}
        />
      </div>
      {menuOpen ? (
        <div id={`${id}-menu`} role="group" aria-label={`Aktionen für ${item.name}`} className="flex flex-wrap gap-2 pb-3 pl-10">
          <Button size="sm" icon="box" onClick={() => onChecked(2)}>
            Habe ich schon
          </Button>
          {item.ingredientId ? (
            <Button size="sm" icon="home" onClick={() => onChecked(2, true)}>
              Immer vorrätig
            </Button>
          ) : null}
          {item.manual ? (
            <Button size="sm" variant="danger" icon="trash" loading={deleting} onClick={onDelete}>
              Löschen
            </Button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

function AddItemForm({ weekStart, onAdded }: { weekStart: string; onAdded: (data: ListData) => void }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [qty, setQty] = useState('');
  const [unit, setUnit] = useState<UnitKey | ''>('');
  const [errors, setErrors] = useState<{ name?: string; qty?: string }>({});
  const form = useRef<HTMLFormElement>(null);

  const focusField = (field: 'name' | 'qty') => form.current?.querySelector<HTMLInputElement>(`[name="${field}"]`)?.focus();

  const add = useMutation({
    mutationFn: (input: { name: string; qty: number | null; unit: UnitKey | null }) => api.addShoppingItem(weekStart, input),
    onSuccess: (data, input) => {
      onAdded(data);
      toast(`${input.name} steht auf der Liste.`);
      setName('');
      setQty('');
      // Stay in the form: people usually add a few things in a row.
      focusField('name');
    },
    onError: (error) => toast(errorMessage(error), 'error'),
  });

  const submit = () => {
    const trimmed = name.trim();
    const amount = qty.trim() === '' ? null : Number(qty.trim().replace(',', '.'));
    const next: typeof errors = {};
    if (!trimmed) next.name = 'Bitte gib einen Namen ein.';
    if (amount !== null && !(amount > 0 && amount <= 100_000)) next.qty = 'Bitte gib eine Zahl über 0 ein.';
    setErrors(next);
    if (next.name || next.qty) {
      focusField(next.name ? 'name' : 'qty');
      return;
    }
    add.mutate({ name: trimmed, qty: amount, unit: amount !== null && unit ? unit : null });
  };

  return (
    <form
      ref={form}
      noValidate
      className="card mt-3 grid grid-cols-2 items-start gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_6.5rem_8.5rem_auto]"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <Field label="Name" error={errors.name} className="col-span-2 sm:col-span-1">
        {(field) => (
          <input
            {...field}
            name="name"
            className="input"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={80}
            required
            autoFocus
            autoComplete="off"
            enterKeyHint="done"
            placeholder="z. B. Küchenrolle"
          />
        )}
      </Field>
      <Field label="Menge (optional)" error={errors.qty}>
        {(field) => (
          <input
            {...field}
            name="qty"
            className="input"
            value={qty}
            onChange={(event) => setQty(event.target.value)}
            inputMode="decimal"
            autoComplete="off"
            maxLength={8}
          />
        )}
      </Field>
      <Field label="Einheit">
        {(field) => (
          <select
            {...field}
            className="input"
            value={unit}
            onChange={(event) => setUnit(UNITS.find((u) => u.key === event.target.value)?.key ?? '')}
          >
            <option value="">–</option>
            {UNITS.map((u) => (
              <option key={u.key} value={u.key}>
                {u.label}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Button type="submit" variant="dark" size="sm" icon="plus" loading={add.isPending} className="col-span-2 sm:col-span-1 sm:mt-[1.625rem]">
        Hinzufügen
      </Button>
    </form>
  );
}

function BringPanel({
  weekStart,
  bring,
  syncScheduled,
  syncing,
  onSync,
}: {
  weekStart: string;
  bring: BringStatusDto;
  syncScheduled: boolean;
  syncing: boolean;
  onSync: () => void;
}) {
  const toast = useToast();
  const headingId = useId();
  const ready = bring.connected && !!bring.listUuid;
  const failed = bring.lastStatus === 'error';

  const exportLink = useMutation({
    mutationFn: () => api.bringExportLink(weekStart),
    onSuccess: ({ deeplink }) => {
      window.open(deeplink, '_blank', 'noopener');
    },
    onError: (error) => toast(errorMessage(error), 'error'),
  });

  return (
    <section className="card p-5" aria-labelledby={headingId}>
      <div className="flex items-center justify-between gap-2">
        <h2 id={headingId} className="flex items-center gap-2 text-lg">
          <Icon name="send" size={18} />
          Bring!
        </h2>
        {ready ? <Badge tone={bring.autoSync ? 'accent' : 'neutral'}>Auto-Sync {bring.autoSync ? 'an' : 'aus'}</Badge> : null}
      </div>

      {!bring.connected ? (
        <>
          <p className="text-muted mt-2 text-[0.95rem]">
            Verbindet euer Bring!-Konto, dann landet die Einkaufsliste automatisch auf eurer gemeinsamen Bring!-Liste.
          </p>
          <Link to="/profil#bring" className={cx(LINK_BUTTON_PRIMARY, 'mt-3 w-full')}>
            Bring! verbinden
          </Link>
        </>
      ) : !ready ? (
        <>
          <p className="text-muted mt-2 text-[0.95rem]">
            Bring! ist verbunden, aber es ist noch keine Liste ausgewählt. Wählt im Profil die Liste aus, auf der euer Einkauf landen soll.
          </p>
          <Link to="/profil#bring" className={cx(LINK_BUTTON_SECONDARY, 'mt-3 w-full')}>
            Liste im Profil wählen
          </Link>
        </>
      ) : (
        <>
          <p className="mt-2 text-[0.95rem]">
            <span className="text-muted">Liste: </span>
            <span className="font-semibold">{bring.listName ?? 'Eure Bring!-Liste'}</span>
          </p>
          <div role="status" aria-live="polite" className="text-muted mt-1 flex flex-col gap-1 text-[0.95rem]">
            {syncing ? <p>Wird an Bring! gesendet …</p> : null}
            {!syncing && syncScheduled ? <p>Änderungen werden in Kürze an Bring! gesendet …</p> : null}
            {!syncing && !syncScheduled && !failed && bring.pending ? <p>Änderungen werden gleich übertragen …</p> : null}
            {!failed && bring.lastStatus === 'ok' && bring.lastSyncedAt !== null ? (
              <p className="inline-flex items-center gap-1.5">
                <Icon name="check" size={15} className="shrink-0" />
                Zuletzt synchronisiert {formatSyncTime(bring.lastSyncedAt)}
              </p>
            ) : null}
            {!failed && bring.lastStatus === null && !bring.pending && !syncScheduled && !syncing ? <p>Noch nicht synchronisiert.</p> : null}
            {!bring.autoSync ? <p>Der automatische Abgleich ist aus – sendet die Liste bei Bedarf selbst.</p> : null}
          </div>
          {failed ? (
            <div className="mt-3">
              <Notice tone="error">
                <p>{bring.lastMessage ?? 'Die letzte Synchronisation mit Bring! ist fehlgeschlagen.'}</p>
                <Button size="sm" icon="refresh" className="mt-2" loading={syncing} onClick={onSync}>
                  Erneut versuchen
                </Button>
              </Notice>
            </div>
          ) : null}
          <Button variant="primary" icon="send" block className="mt-3" loading={syncing} onClick={onSync}>
            An Bring! senden
          </Button>
        </>
      )}

      <div className="border-line mt-4 border-t pt-4">
        <Button icon="link" block loading={exportLink.isPending} onClick={() => exportLink.mutate()}>
          In Bring! öffnen
        </Button>
        <p className="text-muted mt-2 text-sm">
          {ready ? 'Alternative ohne Sync: ' : ''}Nutzt den offiziellen Bring!-Import über einen Link, der 24 Stunden gültig ist.
        </p>
        {exportLink.data ? (
          // Browsers may block a tab that opens after the request instead of directly on the tap.
          <a
            href={exportLink.data.deeplink}
            target="_blank"
            rel="noopener noreferrer"
            className="text-forest-800 mt-1 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold underline underline-offset-2"
          >
            Nichts passiert? Import hier öffnen
            <span className="sr-only"> (öffnet einen neuen Tab)</span>
          </a>
        ) : null}
      </div>
    </section>
  );
}
