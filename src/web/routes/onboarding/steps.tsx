import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import {
  ALLERGIES,
  COMMON_DISLIKES,
  DIETS,
  EQUIPMENT,
  FAVORITE_SOURCE_KEYS,
  GOALS,
  RESTRICTIONS,
  SLOTS,
  SOURCES,
  STORES,
  WEEKDAYS,
  WEEKDAYS_SHORT,
  type SlotKey,
  type StoreKey,
} from '../../../shared/domain';
import {
  BUDGET_MAX_CENTS,
  BUDGET_MIN_CENTS,
  POSTAL_CODE_PATTERN,
  type MemberInput,
  type SettingsPatch,
  type StoreBranch,
} from '../../../shared/schemas';
import { findNearbyStores, StoreLookupError } from '../../../shared/storesNearby';
import type { MemberDto, NearbyStoreDto, SettingsDto } from '../../../shared/types';
import { formatCents } from '../../../shared/units';
import { Icon } from '../../components/icons';
import { branchAddress, formatDistance, StoreLogo } from '../../components/stores';
import { Button, Chip, cx, Field, IconButton, Notice, Stepper, Toggle, useToast } from '../../components/ui';
import { api, errorMessage, keys } from '../../lib/api';

/** Where the setup remembers its current step, so a reload continues there. */
export const STEP_STORAGE_KEY = 'mealprep.onboarding.step';
/** Makes the setup start from its first step again ("Einrichtung neu starten" in the profile). */
export const restartOnboarding = () => sessionStorage.removeItem(STEP_STORAGE_KEY);

export interface StepProps {
  settings: SettingsDto;
  update: (patch: SettingsPatch) => void;
  setMembers: (members: MemberDto[]) => void;
}

const toggle = <T,>(list: readonly T[], value: T): T[] => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="mb-6">
      <legend className="mb-3 text-lg font-bold">{title}</legend>
      <div className="flex flex-wrap gap-2.5">{children}</div>
    </fieldset>
  );
}

// ------------------------------------------------------------------ 1. stores
const sameBranch = (a: StoreBranch | undefined, b: StoreBranch) => !!a && a.street === b.street && a.postalCode === b.postalCode && a.name === b.name;

export function StoresStep({ settings, update }: StepProps) {
  const [postalCode, setPostalCode] = useState(settings.postalCode ?? '');
  const [searched, setSearched] = useState<string | null>(null);
  const nearby = useQuery({
    queryKey: keys.nearbyStores(searched ?? ''),
    // Asked from the browser: the map service does not reliably answer Cloudflare (see storesNearby.ts).
    queryFn: () => findNearbyStores(searched ?? ''),
    enabled: searched !== null,
    staleTime: Infinity,
    retry: false,
  });
  const found = nearby.data?.stores ?? [];

  /** Selects or deselects a chain; `branch` says which market of it the household uses. */
  const setChain = (key: StoreKey, selected: boolean, branch?: StoreBranch) => {
    const stores = selected ? [...settings.stores.filter((s) => s !== key), key] : settings.stores.filter((s) => s !== key);
    const storeBranches = { ...settings.storeBranches };
    if (selected && branch) storeBranches[key] = branch;
    if (!selected) delete storeBranches[key];
    const mainStore = settings.mainStore && stores.includes(settings.mainStore) ? settings.mainStore : (stores[0] ?? null);
    update({ stores, mainStore, storeBranches });
  };
  const toBranch = ({ name, street, postalCode: code, city }: NearbyStoreDto): StoreBranch => ({ name, street, postalCode: code, city });

  return (
    <div>
      <section aria-labelledby="stores-nearby" className="card mb-6 p-4 sm:p-5">
        <h3 id="stores-nearby" className="text-lg font-bold">
          Märkte in eurer Nähe
        </h3>
        <form
          className="mt-3 flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!POSTAL_CODE_PATTERN.test(postalCode)) return;
            if (postalCode !== settings.postalCode) update({ postalCode });
            setSearched(postalCode);
          }}
        >
          <Field label="Postleitzahl" className="w-40">
            {(props) => (
              <input
                {...props}
                className="input"
                inputMode="numeric"
                autoComplete="postal-code"
                pattern="\d{5}"
                maxLength={5}
                placeholder="z. B. 50823"
                value={postalCode}
                onChange={(event) => setPostalCode(event.target.value.replace(/\D/g, ''))}
              />
            )}
          </Field>
          <Button type="submit" variant="primary" icon="search" loading={nearby.isFetching} disabled={!POSTAL_CODE_PATTERN.test(postalCode)}>
            Märkte suchen
          </Button>
        </form>
        <p className="text-muted mt-2 text-sm">
          Gesucht wird in den Karten von OpenStreetMap. Die Anfrage geht von eurem Gerät direkt an den Kartendienst Photon (komoot) –
          mit der Postleitzahl, sonst nichts aus der App.
        </p>

        {nearby.isError ? (
          <div className="mt-4">
            <Notice tone="warn">
              {nearby.error instanceof StoreLookupError && nearby.error.kind === 'not_found'
                ? 'Zu dieser Postleitzahl haben wir nichts gefunden.'
                : 'Die Marktsuche ist gerade nicht erreichbar. Ihr könnt eure Märkte auch direkt unten auswählen.'}
            </Notice>
          </div>
        ) : null}
        {nearby.data && !found.length ? (
          <div className="mt-4">
            <Notice>Rund um {nearby.data.postalCode} haben wir keinen Markt dieser Ketten gefunden. Wählt eure Märkte einfach unten aus.</Notice>
          </div>
        ) : null}
        {found.length ? (
          <>
            <p className="mt-4 font-semibold">
              Rund um {nearby.data?.postalCode}
              {nearby.data?.city ? ` ${nearby.data.city}` : ''} – tippt an, wo ihr einkauft:
            </p>
            <ul className="mt-2 grid gap-2 lg:grid-cols-2">
              {found.map((store) => {
                const chosen = settings.stores.includes(store.store) && sameBranch(settings.storeBranches[store.store], store);
                const isMain = chosen && settings.mainStore === store.store;
                return (
                  <li key={`${store.store}-${store.street}-${store.postalCode}-${store.name}`}>
                    <button
                      type="button"
                      aria-pressed={chosen}
                      onClick={() => setChain(store.store, !chosen, toBranch(store))}
                      className={cx(
                        'flex min-h-16 w-full items-center gap-3 rounded-2xl border-2 bg-white px-3 py-2 text-left transition-colors',
                        chosen ? 'border-forest-800 shadow-(--shadow-card)' : 'border-line hover:border-forest-200',
                      )}
                    >
                      <StoreLogo store={store.store} className="h-10 w-14 shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-bold">{store.name}</span>
                        <span className="text-muted block truncate text-sm">{branchAddress(store) || 'Adresse nicht bekannt'}</span>
                      </span>
                      <span className="shrink-0 text-right text-sm">
                        <span className="text-muted block tabular-nums">{formatDistance(store.distanceM)}</span>
                        {chosen ? (
                          <span className="text-forest-800 inline-flex items-center gap-1 font-bold">
                            <Icon name="check" size={13} strokeWidth={3} /> {isMain ? 'Hauptmarkt' : 'Ausgewählt'}
                          </span>
                        ) : null}
                      </span>
                    </button>
                    {chosen && !isMain ? (
                      <button
                        type="button"
                        onClick={() => update({ mainStore: store.store })}
                        className="text-forest-800 min-h-11 w-full rounded-full text-sm font-semibold underline underline-offset-2"
                      >
                        Als Hauptmarkt
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
            <p className="text-muted mt-2 text-xs">Kartendaten © OpenStreetMap-Mitwirkende. Entfernung ab der Mitte des Postleitzahlgebiets.</p>
          </>
        ) : null}
      </section>

      <h3 className="mb-3 text-lg font-bold">Alle Ketten</h3>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {STORES.map((store) => {
          const selected = settings.stores.includes(store.key);
          const isMain = settings.mainStore === store.key;
          const branch = selected ? settings.storeBranches[store.key] : undefined;
          const nearest = found.find((f) => f.store === store.key);
          return (
            <li key={store.key} className="relative">
              <button
                type="button"
                aria-pressed={selected}
                aria-label={store.label}
                onClick={() => setChain(store.key, !selected, nearest && toBranch(nearest))}
                className={cx(
                  'flex h-28 w-full flex-col items-center justify-center gap-1 rounded-3xl border-2 bg-white px-2 transition-colors',
                  selected ? 'border-forest-800 shadow-(--shadow-card)' : 'border-line hover:border-forest-200',
                )}
              >
                <StoreLogo store={store.key} className="h-11 w-24" />
                {selected ? (
                  <span className="text-forest-800 inline-flex items-center gap-1 text-xs font-bold">
                    <Icon name="check" size={13} strokeWidth={3} /> {isMain ? 'Hauptmarkt' : 'Ausgewählt'}
                  </span>
                ) : (
                  <span className="text-muted text-xs font-semibold">{store.label}</span>
                )}
                {branch?.street ? <span className="text-muted w-full truncate text-center text-xs">{branch.street}</span> : null}
              </button>
              {selected && !isMain ? (
                <button
                  type="button"
                  onClick={() => update({ mainStore: store.key })}
                  className="text-forest-800 mt-1 min-h-11 w-full rounded-full text-sm font-semibold underline underline-offset-2"
                >
                  Als Hauptmarkt
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
      <p className="text-muted mt-4 text-sm">
        Der Hauptmarkt bestimmt die Preisschätzung. Alle Preise sind Circa-Werte, die ihr im Profil anpassen könnt.
      </p>
    </div>
  );
}
// ------------------------------------------------------------------ members
const AVATARS = ['🧑', '👩', '👨', '🧒', '👧', '👦', '👵', '👴'];

function memberInput(member: MemberDto, patch: Partial<MemberInput> = {}): MemberInput {
  return {
    name: member.name,
    kind: member.kind,
    portionFactor: member.portionFactor,
    avatar: member.avatar,
    dislikes: member.dislikes,
    allergies: member.allergies,
    ...patch,
  };
}

export function MembersEditor({ settings, setMembers }: Pick<StepProps, 'settings' | 'setMembers'>) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const done = (members: MemberDto[]) => {
    setMembers(members);
    queryClient.invalidateQueries({ queryKey: keys.settings });
  };
  const create = useMutation({
    mutationFn: (kind: 'adult' | 'child') => {
      const count = settings.members.filter((m) => m.kind === kind).length + 1;
      return api.createMember({
        name: kind === 'adult' ? `Person ${count}` : `Kind ${count}`,
        kind,
        portionFactor: kind === 'adult' ? 1 : 0.5,
        avatar: kind === 'adult' ? '🧑' : '🧒',
        dislikes: [],
        allergies: [],
      });
    },
    onSuccess: (data) => done(data.members),
    onError: (error) => toast(errorMessage(error), 'error'),
  });
  const save = useMutation({
    mutationFn: ({ member, patch }: { member: MemberDto; patch: Partial<MemberInput> }) =>
      api.updateMember(member.id, memberInput(member, patch)),
    onSuccess: (data) => done(data.members),
    onError: (error) => toast(errorMessage(error), 'error'),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.deleteMember(id),
    onSuccess: (data) => done(data.members),
    onError: (error) => toast(errorMessage(error), 'error'),
  });

  const portions = settings.members.reduce((sum, m) => sum + m.portionFactor, 0);

  return (
    <div>
      <ul className="flex flex-col gap-3">
        {settings.members.map((member) => (
          <li key={member.id} className="border-line flex flex-wrap items-center gap-3 rounded-2xl border bg-white p-3">
            <button
              type="button"
              aria-label={`Symbol für ${member.name} ändern`}
              className="bg-forest-50 flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-2xl"
              onClick={() => {
                const next = AVATARS[(AVATARS.indexOf(member.avatar ?? '') + 1) % AVATARS.length] ?? '🧑';
                save.mutate({ member, patch: { avatar: next } });
              }}
            >
              <span aria-hidden="true">{member.avatar ?? '🧑'}</span>
            </button>
            <label className="min-w-36 flex-1">
              <span className="sr-only">Name</span>
              <input
                className="input"
                defaultValue={member.name}
                maxLength={40}
                onBlur={(event) => {
                  const name = event.target.value.trim();
                  if (name && name !== member.name) save.mutate({ member, patch: { name } });
                  else event.target.value = member.name;
                }}
              />
            </label>
            <label>
              <span className="sr-only">Art</span>
              <select
                className="input w-auto"
                value={member.kind}
                onChange={(event) => {
                  const kind = event.target.value as 'adult' | 'child';
                  save.mutate({ member, patch: { kind, portionFactor: kind === 'adult' ? 1 : 0.5 } });
                }}
              >
                <option value="adult">Erwachsen</option>
                <option value="child">Kind</option>
              </select>
            </label>
            <div className="flex items-center gap-2">
              <span className="text-muted text-sm">Portion</span>
              <Stepper
                label={`Portionsgröße von ${member.name}`}
                value={member.portionFactor}
                min={0.25}
                max={2}
                step={0.25}
                format={(v) => `${v.toLocaleString('de-DE')}×`}
                onChange={(portionFactor) => save.mutate({ member, patch: { portionFactor } })}
              />
            </div>
            <IconButton icon="trash" label={`${member.name} entfernen`} onClick={() => remove.mutate(member.id)} />
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button size="sm" icon="plus" onClick={() => create.mutate('adult')} loading={create.isPending}>
          Erwachsene Person
        </Button>
        <Button size="sm" icon="plus" onClick={() => create.mutate('child')} loading={create.isPending}>
          Kind
        </Button>
        <span className="text-muted ml-auto text-sm" role="status">
          {settings.members.length
            ? `Wir kochen für ${portions.toLocaleString('de-DE')} Portionen pro Mahlzeit.`
            : 'Noch niemand eingetragen – wir rechnen mit 2 Portionen.'}
        </span>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ 2. budget
export function BudgetStep({ settings, update, setMembers }: StepProps) {
  return (
    <div className="flex flex-col gap-8">
      <Field label="Wochenbudget für den Einkauf" hint="Wir planen so, dass die geschätzten Kosten darunter bleiben.">
        {(props) => (
          <div>
            <output className="mb-1 block text-4xl font-extrabold tabular-nums" htmlFor={props.id}>
              {formatCents(settings.weeklyBudgetCents).replace(',00', '')}
            </output>
            <input
              {...props}
              type="range"
              className="w-full"
              min={BUDGET_MIN_CENTS / 100}
              max={BUDGET_MAX_CENTS / 100}
              step={5}
              value={settings.weeklyBudgetCents / 100}
              onChange={(event) => update({ weeklyBudgetCents: Number(event.target.value) * 100 })}
            />
            <div className="text-muted flex justify-between text-sm" aria-hidden="true">
              <span>{BUDGET_MIN_CENTS / 100} €</span>
              <span>{BUDGET_MAX_CENTS / 100} €</span>
            </div>
          </div>
        )}
      </Field>
      <div>
        <h3 className="mb-3 text-lg">Für wen kochen wir?</h3>
        <MembersEditor settings={settings} setMembers={setMembers} />
      </div>
      <Toggle
        label="Kinderfreundliche Gerichte"
        description="Mild gewürzt und mit vertrauten Zutaten."
        checked={settings.kidFriendly}
        onChange={(kidFriendly) => update({ kidFriendly })}
      />
    </div>
  );
}

// ------------------------------------------------------------------ 3. diet
export function DietStep({ settings, update }: StepProps) {
  return (
    <div>
      <Group title="Eure Ernährung">
        {DIETS.map((diet) => (
          <Chip key={diet.key} emoji={diet.emoji} selected={settings.diet === diet.key} onToggle={() => update({ diet: diet.key })}>
            {diet.label}
          </Chip>
        ))}
      </Group>
      <Group title="Einschränkungen">
        {RESTRICTIONS.map((item) => (
          <Chip
            key={item.key}
            emoji={item.emoji}
            selected={settings.restrictions.includes(item.key)}
            onToggle={() => update({ restrictions: toggle(settings.restrictions, item.key) })}
          >
            {item.label}
          </Chip>
        ))}
      </Group>
      <Group title="Allergien (gelten für alle)">
        {ALLERGIES.map((item) => (
          <Chip
            key={item.key}
            emoji={item.emoji}
            selected={settings.allergies.includes(item.key)}
            onToggle={() => update({ allergies: toggle(settings.allergies, item.key) })}
          >
            {item.label}
          </Chip>
        ))}
      </Group>
      <p className="text-muted text-sm">
        Allergien werden bei jedem Gericht streng geprüft – auch bei neuen Vorschlägen. Allergien einzelner Personen
        könnt ihr im Profil ergänzen.
      </p>
    </div>
  );
}

// ------------------------------------------------------------------ 4. goals
export function GoalsStep({ settings, update }: StepProps) {
  const macro = settings.macroTargets ?? { proteinPct: 30, carbsPct: 40, fatPct: 30 };
  const sum = macro.proteinPct + macro.carbsPct + macro.fatPct;
  const setMacro = (key: keyof typeof macro, value: number) => update({ macroTargets: { ...macro, [key]: value } });
  return (
    <div>
      <div className="flex flex-wrap gap-2.5">
        {GOALS.map((goal) => (
          <Chip
            key={goal.key}
            emoji={goal.emoji}
            selected={settings.goals.includes(goal.key)}
            onToggle={() => {
              const goals = toggle(settings.goals, goal.key);
              update(goal.key === 'macro_goals' && goals.includes('macro_goals') ? { goals, macroTargets: macro } : { goals });
            }}
          >
            {goal.label}
          </Chip>
        ))}
      </div>
      {settings.goals.includes('macro_goals') ? (
        <fieldset className="border-line mt-6 rounded-2xl border bg-white p-4">
          <legend className="px-1 font-bold">Makro-Ziele (Anteil an den Kalorien)</legend>
          <div className="grid gap-4 sm:grid-cols-3">
            {(
              [
                ['proteinPct', 'Eiweiß'],
                ['carbsPct', 'Kohlenhydrate'],
                ['fatPct', 'Fett'],
              ] as const
            ).map(([key, label]) => (
              <Field key={key} label={`${label} in %`}>
                {(props) => (
                  <input
                    {...props}
                    className="input"
                    type="number"
                    inputMode="numeric"
                    min={5}
                    max={80}
                    value={macro[key]}
                    onChange={(event) => setMacro(key, Math.max(5, Math.min(80, Number(event.target.value) || 5)))}
                  />
                )}
              </Field>
            ))}
          </div>
          {sum !== 100 ? (
            <p className="text-warn mt-2 text-sm" role="status">
              Die Anteile ergeben zusammen {sum} % – ideal sind 100 %.
            </p>
          ) : null}
        </fieldset>
      ) : null}
    </div>
  );
}

// ------------------------------------------------------------------ 5. cook days
const TIME_OPTIONS = [null, 20, 30, 45, 60, 90] as const;

export function DaysStep({ settings, update }: StepProps) {
  const days = [...settings.cookDays].sort((a, b) => a - b);
  const slotsOf = (day: number): SlotKey[] => {
    const configured = settings.mealSlots[String(day)];
    return configured && configured.length ? configured : ['dinner'];
  };
  const toggleSlot = (day: number, slot: SlotKey) => {
    const next = toggle(slotsOf(day), slot);
    update({ mealSlots: { ...settings.mealSlots, [String(day)]: next.length ? next : ['dinner'] } });
  };
  return (
    <div className="flex flex-col gap-8">
      <div>
        <div className="flex flex-wrap justify-center gap-2 sm:gap-3" role="group" aria-label="Kochtage">
          {WEEKDAYS.map((name, index) => {
            const selected = settings.cookDays.includes(index);
            return (
              <button
                key={name}
                type="button"
                aria-pressed={selected}
                aria-label={name}
                onClick={() => update({ cookDays: toggle(settings.cookDays, index) })}
                className={cx(
                  'flex h-24 w-12 flex-col items-center justify-between rounded-full py-3 font-bold transition-colors sm:w-14',
                  selected ? 'bg-forest-900 text-white' : 'border-line text-ink border bg-white',
                )}
              >
                <span>{WEEKDAYS_SHORT[index]}</span>
                <span
                  className={cx(
                    'flex h-6 w-6 items-center justify-center rounded-full',
                    selected ? 'bg-accent text-forest-950' : 'border-forest-200 border-2',
                  )}
                >
                  {selected ? <Icon name="check" size={14} strokeWidth={3} /> : null}
                </span>
              </button>
            );
          })}
        </div>
        <p className="mt-3 text-center font-semibold" role="status">
          {days.length === 1 ? '1 Tag pro Woche' : `${days.length} Tage pro Woche`}
        </p>
      </div>

      {days.length ? (
        <div>
          <h3 className="mb-1 text-lg">Welche Mahlzeiten planen wir?</h3>
          <p className="text-muted mb-3 text-sm">Standard ist das Abendessen. Frühstück und Mittagessen könnt ihr pro Tag dazunehmen.</p>
          <ul className="flex flex-col gap-2">
            {days.map((day) => (
              <li key={day} className="border-line flex flex-wrap items-center gap-2 rounded-2xl border bg-white px-3 py-2">
                <span className="w-28 font-semibold">{WEEKDAYS[day]}</span>
                {SLOTS.map((slot) => (
                  <Chip key={slot.key} selected={slotsOf(day).includes(slot.key)} onToggle={() => toggleSlot(day, slot.key)}>
                    {slot.label}
                  </Chip>
                ))}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <Notice tone="warn">Wählt mindestens einen Kochtag, damit wir planen können.</Notice>
      )}

      <Toggle
        label="Reste als Mittagessen einplanen"
        description="Abends die doppelte Menge kochen – am nächsten Mittag gibt es die Reste (wenn Mittagessen geplant ist)."
        checked={settings.leftoverLunch}
        onChange={(leftoverLunch) => update({ leftoverLunch })}
      />

      <div className="grid gap-4 sm:grid-cols-2">
        {(
          [
            ['maxTimeWeekday', 'Maximale Kochzeit werktags'],
            ['maxTimeWeekend', 'Maximale Kochzeit am Wochenende'],
          ] as const
        ).map(([key, label]) => (
          <Field key={key} label={label}>
            {(props) => (
              <select
                {...props}
                className="input"
                value={settings[key] ?? ''}
                onChange={(event) => update({ [key]: event.target.value ? Number(event.target.value) : null })}
              >
                {TIME_OPTIONS.map((minutes) => (
                  <option key={minutes ?? 'none'} value={minutes ?? ''}>
                    {minutes === null ? 'Keine Grenze' : `${minutes} Minuten`}
                  </option>
                ))}
              </select>
            )}
          </Field>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ 6. equipment
export function EquipmentStep({ settings, update }: StepProps) {
  return (
    <div>
      <div className="bg-forest-50 rounded-3xl p-4 sm:p-6">
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {EQUIPMENT.map((device) => {
            const selected = settings.equipment.includes(device.key);
            return (
              <li key={device.key}>
                <button
                  type="button"
                  aria-pressed={selected}
                  onClick={() => update({ equipment: toggle(settings.equipment, device.key) })}
                  className={cx(
                    'relative flex h-28 w-full flex-col items-center justify-center gap-1 rounded-3xl border-2 font-bold transition-colors',
                    selected ? 'border-forest-800 bg-white shadow-(--shadow-card)' : 'border-transparent bg-white/60 text-muted',
                  )}
                >
                  <span className={cx('text-4xl', !selected && 'opacity-50 grayscale')} aria-hidden="true">
                    {device.emoji}
                  </span>
                  {device.label}
                  {selected ? (
                    <span className="bg-accent text-forest-950 absolute top-2 right-2 flex h-6 w-6 items-center justify-center rounded-full">
                      <Icon name="check" size={14} strokeWidth={3} />
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      <p className="text-muted mt-4 text-sm">Gerichte, für die ein Gerät fehlt, schlagen wir nicht vor.</p>
    </div>
  );
}

// ------------------------------------------------------------------ 7. dislikes (per member)
export function DislikesStep({ settings, setMembers }: StepProps) {
  const toast = useToast();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const catalog = useQuery({ queryKey: keys.catalog, queryFn: api.catalog, staleTime: Infinity });
  const member = settings.members.find((m) => m.id === activeId) ?? settings.members[0];

  const save = useMutation({
    mutationFn: ({ target, patch }: { target: MemberDto; patch: Partial<MemberInput> }) =>
      api.updateMember(target.id, memberInput(target, patch)),
    onSuccess: (data) => setMembers(data.members),
    onError: (error) => toast(errorMessage(error), 'error'),
  });

  const matches = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (needle.length < 2 || !catalog.data) return [];
    return catalog.data.filter((item) => item.name.toLowerCase().includes(needle)).slice(0, 8);
  }, [search, catalog.data]);

  if (!member) {
    return <Notice tone="info">Legt zuerst im Schritt „Budget" die Personen eures Haushalts an – dann könnt ihr hier pro Person auswählen.</Notice>;
  }

  const setDislikes = (dislikes: string[]) => {
    // Optimistic: reflect the tap immediately.
    setMembers(settings.members.map((m) => (m.id === member.id ? { ...m, dislikes } : m)));
    save.mutate({ target: member, patch: { dislikes } });
  };
  const commonKeys = new Set<string>(COMMON_DISLIKES.map((d) => d.key));
  const custom = member.dislikes.filter((key) => !commonKeys.has(key));
  const labelOfKey = (key: string) => {
    const [kind, ...rest] = key.split(':');
    const value = rest.join(':');
    return kind === 'ing' ? (catalog.data?.find((c) => c.id === value)?.name ?? value) : value;
  };
  const needle = search.trim();

  return (
    <div>
      {settings.members.length > 1 ? (
        <div className="mb-5 flex flex-wrap gap-2" role="tablist" aria-label="Person wählen">
          {settings.members.map((m) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={m.id === member.id}
              onClick={() => setActiveId(m.id)}
              className={cx(
                'inline-flex min-h-11 items-center gap-2 rounded-full px-4 font-semibold',
                m.id === member.id ? 'bg-accent text-forest-950' : 'border-line border bg-white',
              )}
            >
              <span aria-hidden="true">{m.avatar ?? '🧑'}</span>
              {m.name}
              {m.dislikes.length ? <span className="text-sm opacity-70">({m.dislikes.length})</span> : null}
            </button>
          ))}
        </div>
      ) : null}

      <div className="relative mb-4">
        <label>
          <span className="sr-only">Zutat suchen</span>
          <span className="text-muted pointer-events-none absolute top-3 left-3.5">
            <Icon name="search" />
          </span>
          <input
            className="input pl-11"
            type="search"
            placeholder="Zutat suchen, z. B. Rosenkohl"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        {needle.length >= 2 ? (
          <ul className="border-line mt-2 flex flex-wrap gap-2 rounded-2xl border bg-white p-3">
            {matches.map((item) => (
              <li key={item.id}>
                <Chip
                  selected={member.dislikes.includes(`ing:${item.id}`)}
                  onToggle={() => {
                    setDislikes(toggle(member.dislikes, `ing:${item.id}`));
                    setSearch('');
                  }}
                >
                  {item.name}
                </Chip>
              </li>
            ))}
            <li>
              <Button
                size="sm"
                icon="plus"
                onClick={() => {
                  setDislikes(toggle(member.dislikes, `text:${needle.toLowerCase().slice(0, 50)}`));
                  setSearch('');
                }}
              >
                „{needle}" als Begriff ausschließen
              </Button>
            </li>
          </ul>
        ) : null}
      </div>

      <h3 className="section-title mb-3">Häufig genannt</h3>
      <div className="flex flex-wrap gap-2.5">
        {COMMON_DISLIKES.map((item) => (
          <Chip key={item.key} selected={member.dislikes.includes(item.key)} onToggle={() => setDislikes(toggle(member.dislikes, item.key))}>
            {item.label}
          </Chip>
        ))}
      </div>

      {custom.length ? (
        <>
          <h3 className="section-title mt-6 mb-3">Außerdem ausgeschlossen</h3>
          <div className="flex flex-wrap gap-2.5">
            {custom.map((key) => (
              <Chip key={key} selected onToggle={() => setDislikes(member.dislikes.filter((k) => k !== key))}>
                {labelOfKey(key)}
              </Chip>
            ))}
          </div>
        </>
      ) : null}
      <p className="text-muted mt-5 text-sm">
        Gerichte mit diesen Zutaten planen wir nicht, solange {member.name} mitisst.
      </p>
    </div>
  );
}

// ------------------------------------------------------------------ 8. favourites & discovery
export function MixStep({ settings, update }: StepProps) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const taste = useQuery({ queryKey: keys.taste, queryFn: api.taste });
  const favorites = useQuery({
    queryKey: keys.recipes({ status: 'library', favorite: true }),
    queryFn: () => api.recipes({ status: 'library', favorite: true }),
  });
  const [likes, setLikes] = useState<string | null>(null);
  const saveLikes = useMutation({
    mutationFn: (freeTextLikes: string) => api.patchTaste({ freeTextLikes }),
    onSuccess: (data) => queryClient.setQueryData(keys.taste, data),
    onError: (error) => toast(errorMessage(error), 'error'),
  });
  const newShare = 100 - settings.favoritesRatio;
  const sources = SOURCES.filter((s) => (FAVORITE_SOURCE_KEYS as readonly string[]).includes(s.key));

  return (
    <div className="flex flex-col gap-8">
      <Field label="Bewährt ↔ Neues entdecken" hint="Wie viele Gerichte pro Woche sollen neue Vorschläge sein?">
        {(props) => (
          <div>
            <output className="mb-1 block text-2xl font-extrabold" htmlFor={props.id}>
              {settings.favoritesRatio} % Favoriten · {newShare} % Neues
            </output>
            <input
              {...props}
              type="range"
              className="w-full"
              min={0}
              max={100}
              step={10}
              value={newShare}
              aria-valuetext={`${newShare} Prozent neue Gerichte`}
              onChange={(event) => update({ favoritesRatio: 100 - Number(event.target.value) })}
            />
            <div className="text-muted flex justify-between text-sm" aria-hidden="true">
              <span>Nur Bewährtes</span>
              <span>Nur Neues</span>
            </div>
          </div>
        )}
      </Field>

      <fieldset>
        <legend className="mb-1 text-lg font-bold">Gewichtung eurer Favoriten-Quellen</legend>
        <p className="text-muted mb-3 text-sm">Mitte = neutral. Weiter rechts kommt eine Quelle häufiger in den Plan.</p>
        <div className="grid gap-x-8 gap-y-2 sm:grid-cols-2">
          {sources.map((source) => {
            const key = source.key as (typeof FAVORITE_SOURCE_KEYS)[number];
            const value = settings.sourceWeights[key] ?? 50;
            return (
              <Field key={key} label={source.label}>
                {(props) => (
                  <input
                    {...props}
                    type="range"
                    className="w-full"
                    min={0}
                    max={100}
                    step={10}
                    value={value}
                    aria-valuetext={value < 40 ? 'seltener' : value > 60 ? 'häufiger' : 'neutral'}
                    onChange={(event) => update({ sourceWeights: { ...settings.sourceWeights, [key]: Number(event.target.value) } })}
                  />
                )}
              </Field>
            );
          })}
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-1 text-lg font-bold">Inspiriert von</legend>
        <p className="text-muted mb-3 text-sm">Welche Quellen und Lieblingsgerichte sollen den Stil der neuen Vorschläge prägen?</p>
        <div className="flex flex-wrap gap-2.5">
          {sources
            .filter((s) => s.key !== 'web' && s.key !== 'own')
            .map((source) => {
              const key = source.key as (typeof FAVORITE_SOURCE_KEYS)[number];
              return (
                <Chip
                  key={key}
                  selected={settings.inspiredBy.sources.includes(key)}
                  onToggle={() => update({ inspiredBy: { ...settings.inspiredBy, sources: toggle(settings.inspiredBy.sources, key) } })}
                >
                  {source.short}
                </Chip>
              );
            })}
        </div>
        {favorites.data?.length ? (
          <div className="mt-3 flex flex-wrap gap-2.5">
            {favorites.data.slice(0, 12).map((recipe) => {
              const selected = settings.inspiredBy.recipeIds.includes(recipe.id);
              return (
                <Chip
                  key={recipe.id}
                  emoji="⭐"
                  selected={selected}
                  disabled={!selected && settings.inspiredBy.recipeIds.length >= 8}
                  onToggle={() => update({ inspiredBy: { ...settings.inspiredBy, recipeIds: toggle(settings.inspiredBy.recipeIds, recipe.id) } })}
                >
                  {recipe.title}
                </Chip>
              );
            })}
          </div>
        ) : (
          <p className="text-muted mt-3 text-sm">
            Sobald ihr Favoriten importiert habt, könnt ihr hier einzelne Lieblingsgerichte als Vorbild auswählen.
          </p>
        )}
      </fieldset>

      <Field label="Was wir sonst noch mögen" hint="Fließt direkt in neue Vorschläge ein. Wird beim Verlassen des Feldes gespeichert.">
        {(props) => (
          <textarea
            {...props}
            className="input min-h-24"
            maxLength={600}
            placeholder="z. B. asiatisch, Ofengerichte, cremige Saucen, keine Aufläufe"
            value={likes ?? taste.data?.freeTextLikes ?? ''}
            onChange={(event) => setLikes(event.target.value)}
            onBlur={() => {
              if (likes !== null && likes !== taste.data?.freeTextLikes) saveLikes.mutate(likes);
            }}
          />
        )}
      </Field>
    </div>
  );
}
