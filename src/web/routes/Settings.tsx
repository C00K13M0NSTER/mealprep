import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { ALLERGIES, STORES } from '../../shared/domain';
import type { TasteEntry } from '../../shared/schemas';
import type { CatalogItemDto, MemberDto, SettingsDto, TasteProfileDto } from '../../shared/types';
import { formatAmount } from '../../shared/units';
import { Icon } from '../components/icons';
import { MemberAvatar } from '../components/member';
import { Badge, Button, Chip, cx, Field, IconButton, Notice, PageHeader, PageLoader, Section, Toggle, useToast } from '../components/ui';
import { api, errorMessage, keys, SESSION_CACHE_KEY, type BringList } from '../lib/api';
import { usePreferences } from '../lib/preferences';
import {
  BudgetStep,
  DaysStep,
  DietStep,
  DislikesStep,
  EquipmentStep,
  GoalsStep,
  MixStep,
  StoresStep,
  type StepProps,
  restartOnboarding,
} from './onboarding/steps';

const PREFERENCE_SECTIONS: { id: string; title: string; Component: (props: StepProps) => React.ReactNode }[] = [
  { id: 'haushalt', title: 'Budget & Personen', Component: BudgetStep },
  { id: 'maerkte', title: 'Supermärkte', Component: StoresStep },
  { id: 'ernaehrung', title: 'Ernährung & Allergien', Component: DietStep },
  { id: 'ziele', title: 'Was euch wichtig ist', Component: GoalsStep },
  { id: 'kochtage', title: 'Kochtage, Mahlzeiten & Zeit', Component: DaysStep },
  { id: 'kueche', title: 'Küchengeräte', Component: EquipmentStep },
  { id: 'abneigungen', title: 'Was ihr nicht mögt (pro Person)', Component: DislikesStep },
  { id: 'mix', title: 'Favoriten & Entdecken', Component: MixStep },
];

/** Profil / Einstellungen (CLAUDE.md §6.3): everything from onboarding stays editable here. */
export function SettingsPage() {
  const preferences = usePreferences();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const session = useQuery({ queryKey: keys.session, queryFn: api.session });

  // Deep links such as /profil#bring open and scroll to their section.
  useEffect(() => {
    if (!location.hash || !preferences.settings) return;
    const target = document.getElementById(location.hash.slice(1));
    if (target instanceof HTMLDetailsElement) target.open = true;
    target?.scrollIntoView({ block: 'start' });
  }, [location.hash, preferences.settings]);

  const logout = useMutation({
    mutationFn: api.logout,
    onSuccess: () => {
      // Household data must not stay in the offline cache of a shared device.
      navigator.serviceWorker?.controller?.postMessage({ type: 'logout' });
      localStorage.removeItem(SESSION_CACHE_KEY);
      queryClient.clear();
      navigate('/login', { replace: true });
    },
  });

  if (!preferences.settings) return <PageLoader />;
  const { settings } = preferences;

  return (
    <div className="page">
      <PageHeader
        title="Profil"
        subtitle={session.data ? session.data.tenant.name : undefined}
        actions={
          <span className="text-muted text-sm" role="status" aria-live="polite">
            {preferences.saving ? 'Speichert …' : 'Änderungen werden automatisch gespeichert'}
          </span>
        }
      />
      {preferences.error ? (
        <div className="mb-4">
          <Notice tone="error">{errorMessage(preferences.error)}</Notice>
        </div>
      ) : null}

      <div className="flex flex-col gap-4">
        <h2 className="section-title mt-2">Vorlieben</h2>
        {PREFERENCE_SECTIONS.map(({ id, title, Component }) => (
          <details key={id} id={id} className="card group scroll-mt-4">
            <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-5 text-lg font-bold [&::-webkit-details-marker]:hidden">
              {title}
              <Icon name="chevronRight" className="transition-transform group-open:rotate-90" />
            </summary>
            <div className="border-line border-t p-5">
              <Component settings={settings} update={preferences.update} setMembers={preferences.setMembers} />
              {id === 'abneigungen' ? <MemberAllergies settings={settings} setMembers={preferences.setMembers} /> : null}
            </div>
          </details>
        ))}

        <Section
          title="Einrichtung neu starten"
          description="Führt euch noch einmal Schritt für Schritt durch alle Fragen vom Anfang. Eure bisherigen Antworten sind vorausgefüllt, der Wochenplan bleibt, wie er ist."
        >
          <Link
            to="/willkommen"
            onClick={restartOnboarding}
            className="border-line text-ink hover:bg-forest-50 inline-flex min-h-12 items-center justify-center gap-2 rounded-full border bg-white px-5 font-semibold transition-colors"
          >
            <Icon name="refresh" size={18} />
            Einrichtung neu starten
          </Link>
        </Section>

        <h2 className="section-title mt-4">Geschmack & Zutaten</h2>
        <TasteProfileSection />
        <IngredientSection settings={settings} />

        <h2 className="section-title mt-4">Verbindungen & Sicherheit</h2>
        <BringSection />
        <PinSection />
        <Section title="Abmelden" description="Auf diesem Gerät abmelden. Offline gespeicherte Daten werden entfernt.">
          <Button variant="danger" icon="logout" onClick={() => logout.mutate()} loading={logout.isPending}>
            Abmelden
          </Button>
        </Section>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ allergies per member
function MemberAllergies({ settings, setMembers }: { settings: SettingsDto; setMembers: (members: MemberDto[]) => void }) {
  const toast = useToast();
  const save = useMutation({
    mutationFn: ({ member, allergies }: { member: MemberDto; allergies: MemberDto['allergies'] }) =>
      api.updateMember(member.id, {
        name: member.name,
        kind: member.kind,
        portionFactor: member.portionFactor,
        avatar: member.avatar,
        dislikes: member.dislikes,
        allergies,
      }),
    onSuccess: (data) => setMembers(data.members),
    onError: (error) => toast(errorMessage(error), 'error'),
  });
  if (!settings.members.length) return null;
  return (
    <div className="border-line mt-6 border-t pt-5">
      <h3 className="mb-1 text-lg">Allergien einzelner Personen</h3>
      <p className="text-muted mb-4 text-sm">Zusätzlich zu den Allergien, die für den ganzen Haushalt gelten.</p>
      <ul className="flex flex-col gap-4">
        {settings.members.map((member) => (
          <li key={member.id}>
            <p className="mb-2 flex items-center gap-2 font-semibold">
              <MemberAvatar member={member} size="sm" />
              {member.name}
            </p>
            <div className="flex flex-wrap gap-2">
              {ALLERGIES.map((allergy) => {
                const selected = member.allergies.includes(allergy.key);
                return (
                  <Chip
                    key={allergy.key}
                    icon={allergy.icon}
                    selected={selected}
                    onToggle={() =>
                      save.mutate({
                        member,
                        allergies: selected ? member.allergies.filter((a) => a !== allergy.key) : [...member.allergies, allergy.key],
                      })
                    }
                  >
                    {allergy.label}
                  </Chip>
                );
              })}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ------------------------------------------------------------------ taste profile (CLAUDE.md §6a)
const TASTE_GROUPS: { kind: TasteEntry['kind']; title: string }[] = [
  { kind: 'ingredient', title: 'Zutaten' },
  { kind: 'cuisine', title: 'Küchen' },
  { kind: 'method', title: 'Zubereitung' },
  { kind: 'tag', title: 'Eigenschaften' },
  { kind: 'source', title: 'Quellen' },
  { kind: 'avoid', title: 'Lieber nicht' },
  { kind: 'note', title: 'Eure Notizen' },
];

function TasteProfileSection() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const taste = useQuery({ queryKey: keys.taste, queryFn: api.taste });
  const [note, setNote] = useState('');
  const onSuccess = (data: TasteProfileDto) => queryClient.setQueryData(keys.taste, data);
  const onError = (error: unknown) => toast(errorMessage(error), 'error');
  const save = useMutation({ mutationFn: (entries: TasteEntry[]) => api.patchTaste({ entries }), onSuccess, onError });
  const refresh = useMutation({
    mutationFn: api.refreshTaste,
    onSuccess: (data) => {
      onSuccess(data);
      toast('Geschmacksprofil aktualisiert.');
    },
    onError,
  });

  const entries = taste.data?.entries ?? [];
  const same = (a: TasteEntry, b: TasteEntry) => a.kind === b.kind && a.key === b.key;
  const change = (entry: TasteEntry, patch: Partial<TasteEntry>) =>
    save.mutate(entries.map((e) => (same(e, entry) ? { ...e, ...patch, pinned: true } : e)));
  const removedCount = entries.filter((e) => e.removed).length;

  return (
    <Section
      title="Das glauben wir über euren Geschmack"
      description="Aus euren Favoriten, Bewertungen und Tausch-Entscheidungen abgeleitet. Es prägt neue Vorschläge – ihr könnt jeden Eintrag ändern oder löschen."
      actions={
        <Button size="sm" icon="refresh" onClick={() => refresh.mutate()} loading={refresh.isPending}>
          Neu berechnen
        </Button>
      }
    >
      {taste.isPending ? (
        <PageLoader />
      ) : taste.isError ? (
        <Notice tone="error">{errorMessage(taste.error)}</Notice>
      ) : (
        <div className="flex flex-col gap-5">
          {entries.filter((e) => !e.removed).length === 0 ? (
            <Notice tone="info">
              Noch wissen wir wenig über euren Geschmack. Importiert Favoriten, bewertet gekochte Gerichte – oder schreibt
              unten selbst auf, was ihr mögt.
            </Notice>
          ) : null}
          {TASTE_GROUPS.map(({ kind, title }) => {
            const group = entries.filter((e) => e.kind === kind && !e.removed).sort((a, b) => b.weight - a.weight);
            if (!group.length) return null;
            return (
              <div key={kind}>
                <h3 className="section-title mb-2">{title}</h3>
                <ul className="flex flex-col gap-2">
                  {group.map((entry) => {
                    const liked = entry.weight > 0 && kind !== 'avoid';
                    return (
                      <li key={`${entry.kind}:${entry.key}`} className="border-line flex flex-wrap items-center gap-2 rounded-2xl border px-3 py-1.5">
                        <span className="min-w-32 flex-1 font-semibold">{entry.label}</span>
                        {entry.pinned ? <Badge>von euch angepasst</Badge> : null}
                        {kind === 'note' ? null : (
                          <span className="text-muted text-sm">
                            {liked ? (entry.weight >= 0.6 ? 'mögt ihr sehr' : 'mögt ihr') : 'kommt weniger gut an'}
                          </span>
                        )}
                        {kind !== 'note' && kind !== 'avoid' ? (
                          <>
                            <IconButton
                              icon="thumbUp"
                              label={`${entry.label}: mögen wir`}
                              active={liked}
                              onClick={() => change(entry, { weight: Math.max(0.6, Math.abs(entry.weight)) })}
                            />
                            <IconButton
                              icon="thumbDown"
                              label={`${entry.label}: mögen wir nicht`}
                              active={!liked}
                              onClick={() => change(entry, { weight: -0.8 })}
                            />
                          </>
                        ) : null}
                        <IconButton icon="trash" label={`${entry.label} löschen`} onClick={() => change(entry, { removed: true })} />
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}

          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const label = note.trim();
              if (!label) return;
              const key = label.toLowerCase().slice(0, 80);
              if (!entries.some((e) => e.kind === 'note' && e.key === key)) {
                save.mutate([...entries, { kind: 'note', key, label, weight: 1, pinned: true, removed: false }]);
              }
              setNote('');
            }}
          >
            <Field label="Eigene Notiz hinzufügen" className="min-w-52 flex-1">
              {(props) => (
                <input
                  {...props}
                  className="input"
                  maxLength={120}
                  placeholder="z. B. Sonntags gern etwas Aufwendigeres"
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                />
              )}
            </Field>
            <Button type="submit" icon="plus" disabled={!note.trim()}>
              Hinzufügen
            </Button>
          </form>

          {removedCount ? (
            <Button
              variant="ghost"
              size="sm"
              className="self-start"
              onClick={() => save.mutate(entries.map((e) => (e.removed ? { ...e, removed: false } : e)))}
            >
              {removedCount} gelöschte Einträge wiederherstellen
            </Button>
          ) : null}
        </div>
      )}
    </Section>
  );
}

// ------------------------------------------------------------------ prices and Bring! article names
function IngredientSection({ settings }: { settings: SettingsDto }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const catalog = useQuery({ queryKey: keys.catalog, queryFn: api.catalog });
  const custom = useQuery({ queryKey: keys.prices, queryFn: api.prices });
  const store = STORES.find((s) => s.key === settings.mainStore);

  const matches = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (needle.length < 2 || !catalog.data) return [];
    return catalog.data.filter((item) => item.name.toLowerCase().includes(needle)).slice(0, 8);
  }, [search, catalog.data]);

  const done = (message: string) => {
    queryClient.invalidateQueries({ queryKey: keys.catalog });
    queryClient.invalidateQueries({ queryKey: keys.prices });
    queryClient.invalidateQueries({ queryKey: ['plan'] });
    queryClient.invalidateQueries({ queryKey: ['shopping'] });
    queryClient.invalidateQueries({ queryKey: ['recipes'] });
    toast(message);
  };
  const onError = (error: unknown) => toast(errorMessage(error), 'error');
  const setPrice = useMutation({
    mutationFn: ({ item, priceCents }: { item: CatalogItemDto; priceCents: number }) =>
      api.setPrice({ ingredientId: item.id, store: settings.mainStore ?? '', packageSize: item.packageSize, priceCents }),
    onSuccess: () => done('Preis gespeichert.'),
    onError,
  });
  const resetPrice = useMutation({
    mutationFn: (item: CatalogItemDto) => api.deletePrice(settings.mainStore ?? '', item.id),
    onSuccess: () => done('Preis zurückgesetzt.'),
    onError,
  });
  const setBringName = useMutation({
    mutationFn: ({ item, name }: { item: CatalogItemDto; name: string | null }) => api.setBringName(item.id, name),
    onSuccess: () => done('Bring!-Name gespeichert.'),
    onError,
  });

  return (
    <Section
      title="Preise & Bring!-Namen"
      description="Alle Preise sind Schätzwerte („ca.“). Passt sie an euren Markt an – und legt fest, unter welchem Namen eine Zutat in Bring! landet."
    >
      {!store ? (
        <Notice tone="info">Wählt oben unter „Supermärkte" einen Hauptmarkt, um Preise anzupassen.</Notice>
      ) : (
        <>
          <Field label={`Zutat suchen (Preise für ${store.label})`}>
            {(props) => (
              <input
                {...props}
                className="input"
                type="search"
                placeholder="z. B. Hähnchenbrust"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            )}
          </Field>
          {search.trim().length >= 2 && !matches.length ? <p className="text-muted mt-3">Keine Zutat gefunden.</p> : null}
          <ul className="mt-3 flex flex-col gap-3">
            {matches.map((item) => {
              const isCustom = !!custom.data?.some((p) => p.ingredientId === item.id && p.store === store.key);
              return (
                <li key={`${item.id}:${item.priceCents}:${item.bringName}`} className="border-line rounded-2xl border p-3">
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <span className="font-bold">{item.name}</span>
                    <span className="text-muted text-sm">Packung: {formatAmount(item.packageSize, item.defaultUnit)}</span>
                    {isCustom ? <Badge tone="accent">eigener Preis</Badge> : null}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Preis pro Packung in €">
                      {(props) => (
                        <div className="flex gap-2">
                          <input
                            {...props}
                            className="input"
                            inputMode="decimal"
                            defaultValue={(item.priceCents / 100).toFixed(2).replace('.', ',')}
                            onBlur={(event) => {
                              const priceCents = Math.round(Number(event.target.value.replace(',', '.')) * 100);
                              if (Number.isFinite(priceCents) && priceCents >= 0 && priceCents !== item.priceCents) {
                                setPrice.mutate({ item, priceCents });
                              }
                            }}
                          />
                          {isCustom ? (
                            <Button size="sm" onClick={() => resetPrice.mutate(item)}>
                              Zurücksetzen
                            </Button>
                          ) : null}
                        </div>
                      )}
                    </Field>
                    <Field label="Name in Bring!">
                      {(props) => (
                        <input
                          {...props}
                          className="input"
                          maxLength={60}
                          defaultValue={item.bringName}
                          onBlur={(event) => {
                            const name = event.target.value.trim();
                            if (name !== item.bringName) setBringName.mutate({ item, name: name || null });
                          }}
                        />
                      )}
                    </Field>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </Section>
  );
}

// ------------------------------------------------------------------ Bring! connection (CLAUDE.md §8.2)
function BringSection() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const status = useQuery({ queryKey: keys.bring, queryFn: api.bring });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [lists, setLists] = useState<BringList[] | null>(null);

  const refreshed = () => {
    queryClient.invalidateQueries({ queryKey: keys.bring });
    queryClient.invalidateQueries({ queryKey: ['shopping'] });
  };
  const connect = useMutation({
    mutationFn: () => api.bringConnect(email.trim(), password),
    onSuccess: (data) => {
      queryClient.setQueryData(keys.bring, data.status);
      setLists(data.lists);
      setPassword('');
      refreshed();
      toast(data.status.listName ? `Mit Bring! verbunden – Liste „${data.status.listName}".` : 'Mit Bring! verbunden. Wählt jetzt eure Liste.');
    },
  });
  const loadLists = useMutation({ mutationFn: api.bringLists, onSuccess: (data) => setLists(data.lists) });
  const setList = useMutation({
    mutationFn: (list: BringList) => api.bringSetList(list.listUuid, list.name),
    onSuccess: (data) => {
      queryClient.setQueryData(keys.bring, data);
      refreshed();
      toast(`Liste „${data.listName}" ausgewählt.`);
    },
    onError: (error) => toast(errorMessage(error), 'error'),
  });
  const setAutoSync = useMutation({
    mutationFn: (autoSync: boolean) => api.bringSettings(autoSync),
    onSuccess: (data) => queryClient.setQueryData(keys.bring, data),
    onError: (error) => toast(errorMessage(error), 'error'),
  });
  const disconnect = useMutation({
    mutationFn: api.bringDisconnect,
    onSuccess: (data) => {
      queryClient.setQueryData(keys.bring, data);
      setLists(null);
      refreshed();
      toast('Bring! wurde getrennt.');
    },
    onError: (error) => toast(errorMessage(error), 'error'),
  });

  const bring = status.data;
  const { mutate: fetchLists } = loadLists;
  useEffect(() => {
    if (bring?.connected && lists === null) fetchLists();
  }, [bring?.connected, lists, fetchLists]);

  return (
    <section id="bring" className="card scroll-mt-4 p-5 sm:p-6">
      <h2 className="text-lg">Bring! Einkaufsliste</h2>
      <p className="text-muted mt-0.5 mb-4 text-sm">
        Nach „Plan bestätigen" landet die Einkaufsliste automatisch in eurer Bring!-Liste. Wir ändern dort nur Artikel,
        die wir selbst gesetzt haben.
      </p>
      {status.isPending ? (
        <PageLoader />
      ) : status.isError ? (
        <Notice tone="error">{errorMessage(status.error)}</Notice>
      ) : !bring?.connected ? (
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            connect.mutate();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="E-Mail eures Bring!-Kontos">
              {(props) => (
                <input {...props} className="input" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
              )}
            </Field>
            <Field label="Bring!-Passwort">
              {(props) => (
                <input
                  {...props}
                  className="input"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              )}
            </Field>
          </div>
          {connect.isError ? <Notice tone="error">{errorMessage(connect.error)}</Notice> : null}
          <details className="border-line rounded-2xl border text-sm">
            <summary className="flex min-h-11 cursor-pointer items-center px-4 font-semibold">
              Ihr meldet euch bei Bring! mit Google, Apple oder Facebook an?
            </summary>
            <div className="text-muted flex flex-col gap-2 px-4 pb-3">
              <p>
                Dann hat euer Bring!-Konto noch kein eigenes Passwort. Legt einmal eines fest – die Anmeldung über Google
                funktioniert danach weiterhin:
              </p>
              <ul className="list-disc pl-5">
                <li>In der Bring!-App: Profil → Weitere Einstellungen → Passwort ändern</li>
                <li>
                  Oder im Browser:{' '}
                  <a
                    href="https://web.getbring.com/app/settings/resetpassword"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-forest-800 font-semibold underline"
                  >
                    Passwort bei Bring! festlegen
                    <span className="sr-only"> (öffnet in einem neuen Tab)</span>
                  </a>
                </li>
              </ul>
              <p>Tragt hier anschließend die E-Mail-Adresse eures Google-Kontos und dieses Passwort ein.</p>
            </div>
          </details>
          <p className="text-muted text-sm">
            Die Zugangsdaten werden verschlüsselt gespeichert und nur für den Abgleich mit Bring! verwendet. Bring! bietet
            dafür keine offizielle Schnittstelle – sollte sie sich ändern, könnt ihr die Liste weiterhin über „In Bring!
            öffnen" übertragen.
          </p>
          <Button type="submit" variant="primary" icon="link" loading={connect.isPending} className="self-start">
            Mit Bring! verbinden
          </Button>
        </form>
      ) : (
        <div className="flex flex-col gap-4">
          <p className="inline-flex flex-wrap items-center gap-2">
            <span className="bg-accent text-forest-950 inline-flex h-7 w-7 items-center justify-center rounded-full">
              <Icon name="check" size={16} strokeWidth={3} />
            </span>
            <span className="font-semibold">Verbunden{bring.email ? ` als ${bring.email}` : ''}</span>
          </p>

          <Field label="Eure gemeinsame Liste" hint={bring.listUuid ? undefined : 'Bitte wählt die Liste aus, in die wir schreiben sollen.'}>
            {(props) => (
              <select
                {...props}
                className="input"
                value={bring.listUuid ?? ''}
                disabled={!lists || setList.isPending}
                onChange={(event) => {
                  const list = lists?.find((l) => l.listUuid === event.target.value);
                  if (list) setList.mutate(list);
                }}
              >
                <option value="" disabled>
                  {lists ? 'Liste wählen …' : 'Listen werden geladen …'}
                </option>
                {(lists ?? (bring.listUuid ? [{ listUuid: bring.listUuid, name: bring.listName ?? 'Liste' }] : [])).map((list) => (
                  <option key={list.listUuid} value={list.listUuid}>
                    {list.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          {loadLists.isError ? <Notice tone="error">{errorMessage(loadLists.error)}</Notice> : null}

          <Toggle
            label="Automatisch synchronisieren"
            description="Sofort nach „Plan bestätigen“, bei späteren Änderungen nach kurzer Wartezeit."
            checked={bring.autoSync}
            onChange={(value) => setAutoSync.mutate(value)}
          />

          {bring.lastStatus === 'error' && bring.lastMessage ? <Notice tone="error">{bring.lastMessage}</Notice> : null}
          {bring.lastStatus === 'ok' && bring.lastSyncedAt ? (
            <p className={cx('text-muted text-sm')}>
              Zuletzt synchronisiert:{' '}
              {new Date(bring.lastSyncedAt).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} Uhr
              {bring.lastMessage ? ` – ${bring.lastMessage}` : ''}
            </p>
          ) : null}

          <Button variant="danger" icon="x" className="self-start" onClick={() => disconnect.mutate()} loading={disconnect.isPending}>
            Verbindung trennen
          </Button>
        </div>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ PIN
function PinSection() {
  const toast = useToast();
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [repeat, setRepeat] = useState('');
  const change = useMutation({
    mutationFn: () => api.changePin(currentPin, newPin),
    onSuccess: () => {
      setCurrentPin('');
      setNewPin('');
      setRepeat('');
      toast('Die PIN wurde geändert.');
    },
  });
  const mismatch = repeat.length > 0 && repeat !== newPin;
  const valid = /^\d{4,8}$/.test(currentPin) && /^\d{4,8}$/.test(newPin) && repeat === newPin;
  const pinProps = { className: 'input', type: 'password', inputMode: 'numeric', pattern: '\\d{4,8}', maxLength: 8, required: true } as const;

  return (
    <Section title="PIN ändern" description="Die PIN schützt den Zugang eures Haushalts. Sie besteht aus 4 bis 8 Ziffern.">
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid) change.mutate();
        }}
      >
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Aktuelle PIN">
            {(props) => (
              <input {...props} {...pinProps} autoComplete="current-password" value={currentPin} onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, ''))} />
            )}
          </Field>
          <Field label="Neue PIN">
            {(props) => (
              <input {...props} {...pinProps} autoComplete="new-password" value={newPin} onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))} />
            )}
          </Field>
          <Field label="Neue PIN wiederholen" error={mismatch ? 'Die beiden PINs stimmen nicht überein.' : undefined}>
            {(props) => (
              <input {...props} {...pinProps} autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value.replace(/\D/g, ''))} />
            )}
          </Field>
        </div>
        {change.isError ? <Notice tone="error">{errorMessage(change.error)}</Notice> : null}
        <Button type="submit" variant="dark" icon="lock" disabled={!valid} loading={change.isPending} className="self-start">
          PIN ändern
        </Button>
      </form>
    </Section>
  );
}
