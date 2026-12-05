# Mealprep

Wochenplanung, Rezeptsammlung und Einkaufsliste für unseren Haushalt – mit automatischem Abgleich nach Bring!.
Die fachliche Spezifikation steht in [CLAUDE.md](./CLAUDE.md).

Läuft auf Cloudflare Workers (Hono + D1), Frontend mit React, Vite und Tailwind.

## Was die App kann

- **PIN-Login** pro Haushalt (Mandant), Sitzung per signiertem Cookie, Schutz vor Durchprobieren.
- **Onboarding** in acht Schritten: Märkte, Budget und Personen, Ernährung, Ziele, Kochtage, Küchengeräte, Abneigungen pro Person, Favoriten ↔ Neues. Alles bleibt im Profil änderbar.
- **Wochenplan**: mischt eure Favoriten mit neuen Vorschlägen, hält Allergien, Abneigungen, Geräte, Kochzeit und Budget ein, begründet jede Auswahl. Tauschen (auch mit Freitext-Wunsch), Sperren, Portionen, Entfernen, „Gekocht" mit Bewertung, Neu planen.
- **Neuvorschläge**: Das System entwirft jede Woche neue Gerichte im Stil eurer Lieblingsrezepte. Jeder Vorschlag wird vor dem Speichern gegen eure Vorgaben geprüft; Nährwerte und Preis werden aus dem eigenen Zutatenkatalog berechnet. Das Geschmacksprofil ist im Profil sichtbar und editierbar.
- **Rezepte**: Bibliothek mit Suche und Filtern, Portionsrechner, Kochmodus (große Schrift, Timer, Display bleibt an), eigenes Anlegen, Import per Link (schema.org), Text oder Foto – immer mit Prüfschritt vor dem Speichern.
- **Einkaufsliste**: zusammengefasst, auf Einkaufsmengen gerundet, nach Supermarkt-Gängen sortiert, Vorrat wird abgezogen.
- **Bring!**: automatischer Abgleich nach „Plan bestätigen"; ändert nur Artikel, die die App selbst gesetzt hat. Als Ausweichweg der offizielle Bring!-Import über einen signierten 24-Stunden-Link.
- **Vorkoch-Session**, **Nährwert-Übersicht**, **PWA** mit Offline-Lesezugriff auf Plan, Rezepte und Liste.

## Lokal starten

Voraussetzung: Node.js 22 oder neuer.

```bash
npm install
npm run seed:local   # legt .dev.vars an (Zufalls-Secrets + PIN), wendet Migrationen an, füllt Demo-Rezepte ein
npm run dev          # http://localhost:5173
```

Die lokale PIN steht danach in `.dev.vars` (`TENANT_BOOTSTRAP`). Die Datei ist von Git ausgeschlossen.

Lokal läuft die App ohne Cloudflare-Login und ohne KI-Schlüssel: Neue Gerichte entwirft dann der eingebaute Generator.
Für Text- und Foto-Import wird eine KI gebraucht (siehe unten).

| Befehl | Zweck |
|---|---|
| `npm run dev` | Vite + Worker lokal |
| `npm run test` | Vitest in der Workers-Laufzeit |
| `npm run typecheck` | TypeScript für Worker, Web und Skripte |
| `npm run lint` | ESLint |
| `npm run build` | Produktions-Build |
| `npm run seed:build` | Katalog-Migration und das Migrations-Modul des Workers neu erzeugen |
| `npm run seed:local` | lokale Datenbank einrichten und mit Demo-Daten füllen |

## Aufbau

```
migrations/          D1-Migrationen (Schema, Zutatenkatalog)
seed/                Zutatenkatalog, Demo-Rezepte, Seed-Skripte
src/shared/          Zod-Schemas, Typen, Einheiten, Zutaten-Erkennung (Frontend + Backend)
src/planner/         Planungs-Engine – reines TypeScript, deterministisch
src/suggestions/     Geschmacksprofil, Prompt, Generierung, Validierung, eingebauter Generator
src/worker/          Hono-App: Middleware, Routen, Repositories, Bring!, Import, KI-Anbindung, Cron
src/web/             React-App
test/                Tests (u. a. Mandanten-Isolation für jedes Repository)
```

Regeln, die der Code einhält: Jede fachliche Tabelle hat `tenant_id`; Routen greifen nur über die
mandantengebundenen Repositories (`createRepos(db, tenantId)`) auf Daten zu; `resolveTenant()` ist die einzige
Stelle, die den Mandanten bestimmt.

## Einrichtung in Cloudflare (einmalig)

Der Deploy über die Cloudflare-Git-Anbindung läuft im echten Konto durch. Das Verhalten der laufenden App bei
Cloudflare (Login, Planung, Bring!, KI) ist dagegen nur lokal in der Workers-Laufzeit getestet.

1. **Secrets setzen** – ohne sie beantwortet der Worker alles außer `/health` mit HTTP 503 und nennt in der
   Meldung, welcher Wert fehlt oder zu kurz ist.

   Im Dashboard: **Workers & Pages → mealprep → Settings → Variables and Secrets → Add**, Typ **Secret**, danach
   **Deploy**. Oder im Terminal:

   ```bash
   npx wrangler secret put SESSION_SECRET        # Zufallswert, mind. 16 Zeichen
   npx wrangler secret put DATA_ENCRYPTION_KEY   # Zufallswert, mind. 16 Zeichen
   npx wrangler secret put TENANT_BOOTSTRAP      # [{"slug":"dahlmann","name":"Familie Dahlmann","pin":"######"}]
   ```

   Zufallswert erzeugen: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.
   `DATA_ENCRYPTION_KEY` verschlüsselt die Bring!-Zugangsdaten; wird er geändert, muss Bring! neu verbunden werden.
   Bei `TENANT_BOOTSTRAP` die `######` durch die eigene PIN aus 4 bis 8 Ziffern ersetzen.

   Wenn die Werte gesetzt sind und die App sie trotzdem vermisst, liegt es fast immer an einem dieser Punkte:

   - Sie stehen unter **Settings → Build → Variables and secrets**. Das sind Variablen für den Build, die laufende
     App sieht sie nicht. Sie gehören in den Abschnitt **Variables and Secrets** weiter oben auf derselben Seite.
   - Der Name weicht ab (Groß-/Kleinschreibung, Leerzeichen am Ende).
   - Sie wurden als Typ „Text" angelegt und danach wurde deployt: Frühere Stände dieser Konfiguration haben solche
     Variablen bei jedem Deploy gelöscht. Inzwischen bleiben sie erhalten (`keep_vars` in `wrangler.jsonc`);
     einmal neu anlegen, am besten als Typ „Secret".

2. **Ressourcen**: `wrangler.jsonc` nennt die D1-Datenbank `mealprep` ohne ID; Wrangler legt sie beim ersten
   Deploy an und findet sie danach über den Namen wieder. Wer die ID lieber festschreibt, legt die Datenbank
   selbst an und trägt `database_id` in `wrangler.jsonc` ein. KV und R2 braucht die App nicht: Rezeptfotos
   liegen in D1 (Tabelle `images`), damit kein R2-Abo nötig ist.

3. **Domain**: Die Subdomain ist noch offen (CLAUDE.md §13). Sobald sie feststeht, den auskommentierten
   `routes`-Eintrag in `wrangler.jsonc` aktivieren.

4. **KI (optional)**: Ohne weiteres Zutun nutzt die App Workers AI, das im kostenlosen Plan enthalten ist.
   Wer lieber Claude nutzt, setzt `npx wrangler secret put ANTHROPIC_API_KEY` – das ist ein kostenpflichtiger
   Dienst von Anthropic. Erzwingen lässt sich der Anbieter über die Variable `LLM_PROVIDER`
   (`auto`, `anthropic`, `workers-ai`, `builtin`).

## Kosten: ausgelegt auf den kostenlosen Cloudflare-Plan

Die App braucht nur Dienste, die im Free-Plan enthalten sind, und kein Zahlungsmittel im Konto:

| Dienst | Wofür | Grenze im Free-Plan |
|---|---|---|
| Workers | App und API | 100.000 Aufrufe pro Tag, 10 ms CPU-Zeit pro Aufruf |
| D1 | alle Daten, auch Rezeptfotos | 500 MB pro Datenbank, 50 Abfragen pro Aufruf |
| Workers AI | neue Gerichte, Text- und Foto-Import | 10.000 Neuronen pro Tag |
| Cron Triggers | Bring!-Abgleich, Wochenvorbereitung | 5 pro Konto, die App nutzt 2 |
| Workers Builds | Deploy bei jedem Push | 3.000 Build-Minuten pro Monat |

Ist ein Tageskontingent aufgebraucht, schlagen Aufrufe bis Mitternacht UTC fehl; berechnet wird im Free-Plan
nichts. Fällt Workers AI aus, entwirft der eingebaute Generator die neuen Gerichte.

Was dafür im Code beachtet ist:

- **Abfragen pro Aufruf**: Lesezugriffe gehen gebündelt in einem `batch()` an D1, das als eine Abfrage zählt.
  `test/free-plan.test.ts` fährt einen Haushalt mit 30 Rezepten durch alle schweren Endpunkte und beide Cron-Jobs
  und schlägt fehl, sobald ein Aufruf mehr als 25 Abfragen braucht (aktuell höchstens 20).
- **Cron**: Pro Lauf wird ein Haushalt vorbereitet und werden höchstens drei Bring!-Abgleiche ausgeführt; der
  Rest folgt im nächsten Lauf fünf Minuten später.
- **Bring!**: Alle Artikel einer Woche gehen in einem Sammelaufruf raus statt einzeln (Grenze: 50 externe Aufrufe).
- **PIN-Hash**: PBKDF2 mit 10.000 Runden. Mehr Runden würden die CPU-Grenze sprengen und eine 4–8-stellige PIN
  ohnehin nicht schützen; gegen Durchprobieren wirken Rate-Limit und wachsende Wartezeit.
- **Fotos**: werden im Browser auf höchstens 1600 px verkleinert; ein Bild darf 1,4 MB groß sein. 500 MB reichen
  damit für grob 1.000 bis 2.000 Rezeptfotos.

**Nicht garantiert ist die CPU-Grenze von 10 ms.** Auf dem Entwicklungsrechner gemessen braucht eine
Wochenplanung rund 2 ms, beim ersten Lauf nach dem Start aber rund 17 ms, weil der Code dann noch nicht optimiert
ist – so verhält sich auch eine frisch gestartete Worker-Instanz. Cloudflare
duldet laut [Doku](https://developers.cloudflare.com/workers/platform/limits/#cpu-time) gelegentliche
Überschreitungen und bricht erst ab, wenn ein Worker die Grenze regelmäßig reißt (Fehler 1102, „Worker exceeded
resource limits"). Ob das in der Praxis auftritt, zeigt nur der Betrieb: Die CPU-Zeit jedes Aufrufs steht im
Dashboard unter **Workers & Pages → mealprep → Observability**. Mit mehreren Haushalten wird außerdem der Login
teurer, weil eine reine PIN-Anmeldung die PIN gegen jeden Haushalt prüfen muss.

## Deployment

Jeder Push auf `main` rollt aus – nie von Hand deployen. Es gibt zwei Wege; **nur einen davon aktiv lassen**,
sonst wird doppelt ausgerollt:

1. **Cloudflare-Git-Anbindung (Workers Builds)**: Cloudflare ruft `npx wrangler deploy` auf, und
   `wrangler.jsonc` baut die App dabei selbst (`npm run build`). Ein eigener Build-Befehl ist nicht nötig.
   **Einmalige Voraussetzung:** Das von Cloudflare erzeugte Build-Token darf Workers verwalten,
   aber kein D1 – siehe „Wenn der Cloudflare-Build fehlschlägt".
2. **GitHub Actions** (`.github/workflows/deploy.yml`): Lint → Typecheck → Tests → Build → D1-Migrationen →
   `wrangler deploy`. Der Deploy-Job braucht die Repository-Secrets `CLOUDFLARE_API_TOKEN` und
   `CLOUDFLARE_ACCOUNT_ID`; fehlen sie, laufen nur die Prüfungen und der Deploy wird übersprungen.

Die Prüfungen aus GitHub Actions laufen in beiden Fällen bei jedem Push.

**Migrationen** wendet der Worker beim Start selbst an (`src/worker/db/migrate.ts`) und verbucht sie in derselben
Tabelle wie `wrangler d1 migrations apply`. Dadurch ist auch der allererste Deploy sicher, bei dem die Datenbank
erst angelegt wird. Nach einer neuen Migration `npm run seed:build` ausführen – ein Test schlägt fehl, wenn das
vergessen wurde.

### Wenn der Cloudflare-Build fehlschlägt

Das Log steht im Cloudflare-Dashboard unter **Workers & Pages → mealprep → Deployments → Build**.
Die Ursachen, die beim ersten Deploy aufgetreten sind:

- **D1-Recht fehlt am Build-Token.** Das automatisch erzeugte Token („Workers Builds …") hat laut
  [Cloudflare-Doku](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/#api-token) kein D1-Recht
  und kann die Datenbank `mealprep` deshalb weder anlegen noch finden. Abhilfe, eine von beiden:
  - Unter **Mein Profil → API-Token** das Token bearbeiten und **Account → D1 → Bearbeiten** ergänzen, dann den
    Build im Dashboard erneut starten. Wrangler legt die Datenbank dann selbst an.
  - Oder die Datenbank von Hand anlegen (Dashboard oder `npx wrangler d1 create mealprep`) und ihre `database_id`
    in `wrangler.jsonc` beim Eintrag `d1_databases` ergänzen.
- **`Please enable R2 through the Cloudflare Dashboard [code: 10136]`.** Ein früherer Stand der Konfiguration
  verlangte einen R2-Bucket für Rezeptfotos; R2 muss im Konto eigens gebucht werden. Die Fotos liegen jetzt in D1,
  die R2-Bindung ist entfernt.
- **`a namespace with this account ID and title already exists [code: 10014]`.** Ein früherer Stand der
  Konfiguration enthielt eine ungenutzte KV-Bindung; ein abgebrochener Deploy hat den Namespace `mealprep-cache`
  angelegt, den Wrangler beim nächsten Versuch nicht wiederfand. Die Bindung ist entfernt. Der übrig gebliebene
  Namespace kann unter **Storage & Databases → KV** gelöscht werden.

Die Tabellen muss niemand anlegen: Das übernimmt der Worker beim ersten Aufruf.

## Cron-Jobs

- alle 5 Minuten: ausstehende Bring!-Abgleiche (verzögert nach Planänderungen, Wiederholung nach Fehlern)
- Samstag 02:00 UTC: Vorschlags-Vorrat auffüllen, Geschmacksprofil aktualisieren, alte Vorschläge archivieren,
  Planentwurf für die kommende Woche anlegen; außerdem ungenutzte Bilder und alte Login-Sperren löschen

Die Wochenvorbereitung läuft pro Haushalt einmal je Woche. Gibt es mehrere Haushalte, übernimmt der Samstagslauf
den ersten, die übrigen folgen am Wochenende einzeln in den 5-Minuten-Läufen, in denen kein Bring!-Abgleich ansteht.

## Rechtliches

Importierte Rezepte sind nur für den privaten Gebrauch im eigenen Haushalt gedacht. Es gibt kein Teilen über
Haushalte hinweg und kein automatisches Massen-Abrufen von Webseiten; Quelle und Link werden immer mitgespeichert.
Preise sind Schätzwerte und in der App mit „ca." gekennzeichnet.
