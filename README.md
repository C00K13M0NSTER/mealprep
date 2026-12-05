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

Diese Schritte konnten bei der Entwicklung nicht gegen ein echtes Cloudflare-Konto getestet werden; geprüft ist
der Deploy-Weg lokal mit einem frischen Klon und leerer Datenbank.

1. **Secrets setzen** – ohne sie beantwortet der Worker alles außer `/health` mit HTTP 503:

   ```bash
   npx wrangler secret put SESSION_SECRET        # Zufallswert, mind. 16 Zeichen
   npx wrangler secret put DATA_ENCRYPTION_KEY   # Zufallswert, mind. 16 Zeichen
   npx wrangler secret put TENANT_BOOTSTRAP      # [{"slug":"dahlmann","name":"Familie Dahlmann","pin":"######"}]
   ```

   Zufallswert erzeugen: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.
   `DATA_ENCRYPTION_KEY` verschlüsselt die Bring!-Zugangsdaten; wird er geändert, muss Bring! neu verbunden werden.

2. **Ressourcen**: `wrangler.jsonc` nennt die D1-Datenbank `mealprep` ohne ID; Wrangler legt sie beim ersten
   Deploy an und findet sie danach über den Namen wieder. Wer die ID lieber festschreibt, legt die Datenbank
   selbst an und trägt `database_id` in `wrangler.jsonc` ein. KV und R2 braucht die App nicht: Rezeptfotos
   liegen in D1 (Tabelle `images`), damit kein R2-Abo nötig ist.

3. **Domain**: Die Subdomain ist noch offen (CLAUDE.md §13). Sobald sie feststeht, den auskommentierten
   `routes`-Eintrag in `wrangler.jsonc` aktivieren.

4. **KI (optional, empfohlen)**: `npx wrangler secret put ANTHROPIC_API_KEY`. Ohne Schlüssel nutzt die App Workers AI.
   Erzwingen lässt sich der Anbieter über die Variable `LLM_PROVIDER` (`auto`, `anthropic`, `workers-ai`, `builtin`).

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
  Planentwurf für die kommende Woche anlegen

## Rechtliches

Importierte Rezepte sind nur für den privaten Gebrauch im eigenen Haushalt gedacht. Es gibt kein Teilen über
Haushalte hinweg und kein automatisches Massen-Abrufen von Webseiten; Quelle und Link werden immer mitgespeichert.
Preise sind Schätzwerte und in der App mit „ca." gekennzeichnet.
