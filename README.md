# Mealprep

Wochenplanung, Rezeptsammlung und Einkaufsliste für unseren Haushalt – mit automatischem Abgleich nach Bring!.
Die fachliche Spezifikation steht in [CLAUDE.md](./CLAUDE.md).

Läuft auf Cloudflare Workers (Hono + D1), Frontend mit React, Vite und Tailwind.

## Was die App kann

- **PIN-Login** pro Haushalt (Mandant), Sitzung per signiertem Cookie, Schutz vor Durchprobieren.
- **Onboarding** in acht Schritten: Märkte, Budget und Personen, Ernährung, Ziele, Kochtage, Küchengeräte, Abneigungen pro Person, Favoriten ↔ Neues. Alles bleibt im Profil änderbar; über „Profil → Einrichtung neu starten“ lassen sich die Schritte jederzeit noch einmal durchlaufen (der Wochenplan bleibt dabei unverändert).
- **Märkte in der Nähe**: Nach Eingabe der Postleitzahl zeigt die App die nächsten Filialen der zehn Ketten mit Straße und Entfernung; die gewählte Filiale steht dann im Wochenplan. Die Suche läuft über OpenStreetMap (Dienst Photon von komoot, kostenlos, ohne Schlüssel). Sie geht direkt vom Browser an den Dienst, weil dieser Anfragen aus dem Cloudflare-Netz nur unzuverlässig annimmt; aus der App wird dabei nur die Postleitzahl übermittelt.
- **Wochenplan**: mischt eure Favoriten mit neuen Vorschlägen, hält Allergien, Abneigungen, Geräte, Kochzeit und Budget ein, begründet jede Auswahl. Die Seite zeigt beides zugleich: links groß das Gericht des gewählten Tages mit Bild, Zeit, Preis, Nährwerten und „Jetzt kochen“, rechts, fast gleich breit, die ganze Woche als Liste mit großen Bildern, darunter Budget, Nährwerte, Markt und Planstatus. Ohne Auswahl steht links das heutige Gericht; ein Tipp auf einen Tag holt ihn nach links. Auf dem Handy liegt die Woche unter dem Gericht. „Woche“ öffnet die laufende Woche, solange sie geplant ist, sonst die Woche, die als nächste zu planen ist. Tauschen (auch mit Freitext-Wunsch), Sperren, Portionen, Entfernen, „Gekocht" mit Bewertung, Neu planen. Eine Woche lässt sich auch ganz von Hand zusammenstellen: bei einer leeren Woche über „Selbst zusammenstellen“, bei einer geplanten über „Planen → Woche leeren“ (gesperrte und gekochte Gerichte bleiben). Einzelne Gerichte ersetzt man über „Tauschen → Selbst aussuchen“ durch ein beliebiges Rezept. Teils-teils geht ebenfalls: eigene Gerichte sperren, den Rest neu planen lassen.
- **Gestaltung**: Die Schrift (Gabarito, SIL Open Font License) liegt in der App selbst, sie funktioniert offline und es wird nichts von einem Schrift-Dienst geladen. Symbole sind durchgehend gezeichnet, Emojis kommen nicht vor; Personen erscheinen als Anfangsbuchstabe auf farbigem Grund. Was die Oberfläche ausmacht, steht in `DESIGN.md`, für wen sie gebaut ist in `PRODUCT.md`.
- **Neuvorschläge**: Das System entwirft jede Woche neue Gerichte im Stil eurer Lieblingsrezepte. Jeder Vorschlag wird vor dem Speichern gegen eure Vorgaben geprüft; Nährwerte und Preis werden aus dem eigenen Zutatenkatalog berechnet. Das Geschmacksprofil ist im Profil sichtbar und editierbar. Gerichte ohne Foto bekommen ein KI-Bild, das als solches gekennzeichnet ist.
- **Rezepte**: Bibliothek mit Suche und Filtern, Portionsrechner, Kochmodus (große Schrift, Timer, Display bleibt an), eigenes Anlegen, Import per Link, Text oder Foto – immer mit Prüfschritt vor dem Speichern.
- **Import per Link** (Rezepte → Importieren):
  - *KptnCook*: Ein Teilen-Link wird direkt aus den Daten der App gelesen – Zutaten mit Mengen, Schritte mit Timern, Nährwerte und Titelbild, ohne KI. „Heute bei KptnCook“ zeigt die Tagesrezepte zum Übernehmen. Es gibt keine Anmeldung am KptnCook-Konto; Favoriten kommen deshalb einzeln über „Teilen“ in die App. Grundlage ist die inoffizielle Schnittstelle, wie sie das Open-Source-Projekt [`ephes/kptncook`](https://github.com/ephes/kptncook) dokumentiert (`src/worker/integrations/kptncook/client.ts`).
  - *Instagram*: Bei einem Link zu einem Reel oder Beitrag liest die App den Text darunter (die Daten, die Instagram für Link-Vorschauen bereitstellt – eine Anfrage pro eingefügtem Link, keine Anmeldung) und die KI holt das Rezept heraus; was sie liest, muss in der Caption stehen. Das ist ein Versuch ohne Garantie: Instagram schickt einen Teil der Anfragen aus dem Cloudflare-Netz auf seine Anmeldeseite – live gemessen anfangs etwa vier von zehn, nach vielen Anfragen in kurzer Zeit fast alle. Die Import-Seite versucht es dann einmal erneut und bietet sonst Screenshots (über „Fotos“) oder „Caption einfügen“ an. Eine Anmeldung mit einem Instagram-Konto, um das zu umgehen, ist bewusst nicht eingebaut: Der offizielle Login gibt nur Zugriff auf das eigene Konto, und ein hinterlegtes Passwort oder eine Sitzung verstieße gegen Instagrams Bedingungen und gefährdete das Konto. Steht das Rezept nur im Video, bleiben ohnehin Screenshots.
  - *Webseiten*: schema.org-Rezeptdaten, sonst liest die KI den Seitentext.
  - *Teilen statt Kopieren*: `/rezepte/import?url=<Link>` liest einen Link sofort ein. Auf Android taucht die installierte App im Teilen-Menü auf; für iPhone und iPad beschreibt die Import-Seite einen Kurzbefehl, der dasselbe leistet. Ohne Einrichtung geht es mit „Link kopieren“ und dem Knopf „Einfügen“.
- **Einkaufsliste**: zusammengefasst, auf Einkaufsmengen gerundet, nach Supermarkt-Gängen sortiert, Vorrat wird abgezogen. Der Vorrat (was immer zu Hause ist) liegt im selben Bereich „Einkauf“ und ist dort über den Umschalter „Einkaufsliste / Vorrat“ zu erreichen.
- **Bring!**: automatischer Abgleich nach „Plan bestätigen"; ändert nur Artikel, die die App selbst gesetzt hat. Als Ausweichweg der offizielle Bring!-Import über einen signierten 24-Stunden-Link. Verbunden wird mit E-Mail und Passwort des Bring!-Kontos; wer sich dort über Google, Apple oder Facebook anmeldet, legt in Bring! einmal ein Passwort fest (Profil → Weitere Einstellungen → Passwort ändern) – die bisherige Anmeldung bleibt daneben bestehen.
- **Fitness**: Rechner pro erwachsener Person (Grund- und Gesamtumsatz nach Mifflin-St Jeor, Ziel Abnehmen/Halten/Aufbauen) mit frei wählbarem Eiweiß-Ziel. Daraus entsteht ein Tagesplan für die Woche: Was im Wochenplan steht, zählt mit dem eigenen Anteil; die Lücken füllt die App mit einfachen Bausteinen in Alltagsmengen („½ Becher Skyr (225 g) + 1 Messlöffel Whey (30 g) + 100 g Beeren → 49 g Eiweiß“), passend zu Ernährungsform, Allergien und Abneigungen. Vorschläge lassen sich tauschen, die Zutaten kommen mit einem Klick auf die Einkaufsliste. Die Werte sind Richtwerte und ersetzen keine Beratung; das Ziel geht nie unter den Grundumsatz, für Kinder gibt es keinen Plan.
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
src/fitness/         Fitness-Rechner und Tagesplan – reines TypeScript, deterministisch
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

1. **PIN setzen** – das ist die einzige Pflichtangabe.

   Im Dashboard: **Workers & Pages → mealprep → Settings → Variables and Secrets → Add**, Typ **Secret**,
   Name `APP_PIN`, Wert die PIN aus 4 bis 8 Ziffern (nur die Ziffern, keine Anführungszeichen), danach **Deploy**.
   Oder im Terminal: `npx wrangler secret put APP_PIN`.

   Gespeichert wird in der Datenbank nur ein Hash der PIN. Ändert man `APP_PIN`, gilt ab der nächsten Anmeldung
   die neue PIN. Name und Kürzel des Haushalts stehen in `wrangler.jsonc` (`HOUSEHOLD_NAME`, `HOUSEHOLD_SLUG`).

   Optional, alle ebenfalls unter **Variables and Secrets**:

   | Name | Wofür | Ohne den Wert |
   |---|---|---|
   | `DATA_ENCRYPTION_KEY` | verschlüsselt die Bring!-Zugangsdaten (beliebige Zeichenkette, mind. 16 Zeichen) | alles läuft, nur Bring! lässt sich nicht verbinden |
   | `SESSION_SECRET` | Schlüssel für die Anmelde-Cookies (mind. 16 Zeichen) | die App erzeugt selbst einen Zufallsschlüssel und legt ihn in der Datenbank ab |
   | `TENANT_BOOTSTRAP` | weitere Haushalte: `[{"slug":"oma","name":"Oma & Opa","pin":"1234"}]` | es gibt nur den Haushalt von `APP_PIN` |
   | `ANTHROPIC_API_KEY` | Claude statt Workers AI (kostenpflichtig) | Workers AI bzw. der eingebaute Generator |

   Ändert man `SESSION_SECRET`, müssen sich alle neu anmelden; ändert man `DATA_ENCRYPTION_KEY`, muss Bring! neu
   verbunden werden. Ein gesetzter, aber zu kurzer Wert wird nicht stillschweigend hingenommen: Die App antwortet
   dann mit HTTP 503 und nennt die Variable.

   Ob ein Wert beim Worker ankommt, zeigt `https://mealprep.dahlmann.family/health`: Dort steht je Einstellung
   nur der Zustand (`set`, `missing`, `invalid`, `too_short`, `generated`), nie ein Wert.

   Wenn ein Wert gesetzt ist und die App ihn trotzdem vermisst, liegt es fast immer an einem dieser Punkte:

   - Er steht unter **Settings → Build → Variables and secrets**. Das sind Variablen für den Build, die laufende
     App sieht sie nicht. Er gehört in den Abschnitt **Variables and Secrets** weiter oben auf derselben Seite.
   - Der Name weicht ab (Groß-/Kleinschreibung, Leerzeichen am Ende).
   - Nach dem Anlegen wurde nicht auf **Deploy** geklickt.

   Meldet die Anmeldung „Diese PIN stimmt leider nicht", obwohl die PIN stimmen müsste: `APP_PIN` einmal neu
   setzen. Ist an der Einrichtung etwas falsch, steht es in der Meldung dabei. Nach mehreren Fehlversuchen
   verlangt die Anmeldung eine Wartezeit („Zu viele Fehlversuche"), in der auch die richtige PIN abgewiesen
   wird; eine neu gesetzte `APP_PIN` hebt alle Wartezeiten sofort auf.

2. **Ressourcen**: `wrangler.jsonc` nennt die D1-Datenbank `mealprep` ohne ID; Wrangler legt sie beim ersten
   Deploy an und findet sie danach über den Namen wieder. Wer die ID lieber festschreibt, legt die Datenbank
   selbst an und trägt `database_id` in `wrangler.jsonc` ein. KV und R2 braucht die App nicht: Rezeptfotos
   liegen in D1 (Tabelle `images`), damit kein R2-Abo nötig ist.

3. **Domain**: Die App läuft unter `mealprep.dahlmann.family` (Eintrag `routes` in `wrangler.jsonc`). Die Zone
   `dahlmann.family` muss im selben Cloudflare-Konto liegen; den DNS-Eintrag legt der Deploy an. Die
   `workers.dev`-Adresse bleibt zusätzlich erreichbar (`workers_dev`).

4. **KI (optional)**: Ohne weiteres Zutun nutzt die App Workers AI, das im kostenlosen Plan enthalten ist.
   Wer lieber Claude nutzt, setzt das Secret `ANTHROPIC_API_KEY` – das ist ein kostenpflichtiger
   Dienst von Anthropic. Erzwingen lässt sich der Anbieter über die Variable `LLM_PROVIDER`
   (`auto`, `anthropic`, `workers-ai`, `builtin`).

   Die Workers-AI-Modelle stehen als Variablen in `wrangler.jsonc`:

   | Variable | Modell | Aufgabe |
   |---|---|---|
   | `WORKERS_AI_MODEL` | Mistral Small 3.1 (24B) | neue Gerichte, Text-Import, Bildbeschreibung |
   | `WORKERS_AI_VISION_MODEL` | Mistral Small 3.1 (24B) | Foto-Import (Screenshots, Buchseiten) |
   | `WORKERS_AI_IMAGE_MODEL` | FLUX.2 klein 4B | Bilder für Gerichte ohne Foto (896×672) |

   Gewählt nach Versuchen auf der laufenden App: Mistral schrieb in drei von drei Läufen gültige, sorgfältigere
   deutsche Rezepte und kostet etwa ein Drittel der Neuronen von Llama 3.3 70B. `gpt-oss-120b` schrieb noch
   bessere Rezepte, brauchte aber rund 30 Sekunden pro Gericht; `gemma-4-26b` lieferte leere Antworten.

   **KI prüfen:** Angemeldet lässt `POST /api/ai/test` das eingestellte Modell (oder mit `{"model": "…"}` eines aus
   der Liste in `src/worker/routes/recipes.ts`) ein Gericht für den eigenen Haushalt schreiben und meldet, was die
   Prüfung dazu sagt. Gespeichert wird dabei nichts. Welcher Anbieter aktiv ist, steht unter `/health` (`ai`).

## Kosten: ausgelegt auf den kostenlosen Cloudflare-Plan

Die App braucht nur Dienste, die im Free-Plan enthalten sind, und kein Zahlungsmittel im Konto:

| Dienst | Wofür | Grenze im Free-Plan |
|---|---|---|
| Workers | App und API | 100.000 Aufrufe pro Tag, 10 ms CPU-Zeit pro Aufruf |
| D1 | alle Daten, auch Rezeptfotos und KI-Bilder | 500 MB pro Datenbank, 50 Abfragen pro Aufruf |
| Workers AI | neue Gerichte, Text- und Foto-Import, Bilder für Gerichte | 10.000 Neuronen pro Tag |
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
- **KI-Bilder**: Ein Gericht ohne Foto bekommt ein Bild, sobald seine Karte sichtbar wird – einmal erzeugt, dann
  gespeichert (rund 450 KB, laut Preisliste etwa 60 Neuronen). Pro Haushalt entstehen höchstens 40 Bilder am Tag.
  Damit die Bilder nicht künstlich aussehen, beschreibt das Textmodell erst den fertigen Teller auf Englisch;
  aufgenommen wird er als Handyfoto zu Hause bei Tageslicht, mit wechselndem Untergrund und Blickwinkel.
  Bilder archivierter Vorschläge werden wieder gelöscht. Auf der Rezeptseite lässt sich ein KI-Bild neu erzeugen;
  ein eigenes Foto wird nie ersetzt.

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

Die Marktsuche nutzt Kartendaten von © OpenStreetMap-Mitwirkenden (ODbL); Webseiten der Supermärkte werden nicht
ausgelesen. Die Logos der Märkte stammen von Wikimedia Commons (dort als gemeinfrei eingestuft), bleiben Marken der
jeweiligen Unternehmen und bezeichnen nur den gewählten Markt – Quellen in `src/web/assets/stores/README.md`.
