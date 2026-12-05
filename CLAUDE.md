# CLAUDE.md – Projekt „mealprep" (dahlmann.family)

> Arbeitsanweisung für Claude (über GitHub Copilot in VS Code).
> Lies diese Datei vollständig, bevor du Code schreibst. Bei Konflikten zwischen dieser Datei und einer spontanen Idee gewinnt diese Datei – oder du fragst nach.

---

## 1. Ziel

Wir bauen die **ultimative Mealprep-Webseite für unsere Familie**: Wochenplanung, Rezeptsammlung aus unseren Lieblingsquellen, automatische Einkaufsliste mit **vollautomatischem Sync nach Bring!**.

Vorbild für UX und Ablauf ist die App **Whipp** (siehe Abschnitt 6): kurzes Onboarding → „Wir planen deine Woche" → Wochenplan mit Budget, Nährwerten, Rezeptkarten → Einkaufsliste.

Die Rezepte kommen aus **zwei Säulen**, die der Planer mischt:

1. **Eigene Neuvorschläge des Systems** – Die App schlägt **immer auch neue Gerichte** vor, die wir noch nicht kennen. Diese generiert sie selbst (KI) auf Basis unserer Vorlieben, Abneigungen, Ziele, Geräte und Budget **und** im Stil unserer Lieblingsgerichte (siehe §6a). Dadurch wird der Plan nie langweilig, auch wenn die Bibliothek klein ist.
2. **Unsere Favoriten-Bibliothek** – Gerichte, die wir bereits lieben und importieren:

| Quelle | Art | Import-Weg |
|---|---|---|
| **KptnCook** (Favoriten) | App/Web | Share-Link / URL → Parser, Fallback: Text einfügen |
| **therawberry** (Instagram) | Reels/Posts | Caption-Text oder Screenshot einfügen → KI-Extraktion |
| **Size Zero** (Fitnessprogramm, App) | Programm-Rezepte | Screenshot/Foto oder manuell → KI-Extraktion |
| **Jamie Oliver** (Kochbuch, schnelle Gerichte) | gedrucktes Buch | Foto der Buchseite → OCR/KI-Extraktion |
| Beliebige Webseite | Web | URL → schema.org/JSON-LD `Recipe` parsen |
| Eigene Rezepte | – | Formular |

Die Favoriten sind dabei **zugleich Rezeptquelle und Geschmacksprofil**: Was wir importieren, gut bewerten oder oft kochen, steuert, welche neuen Gerichte das System vorschlägt.

Alles muss **dynamisch und individuell** sein: Vorlieben, Abneigungen, Ziele, Kochtage, Geräte, Budget, Personen – pro Haushalt (Mandant) konfigurierbar und jederzeit änderbar.

---

## 2. Rahmenbedingungen (nicht verhandelbar)

- **Hosting:** Cloudflare Workers, Domain `dahlmann.family`.
  - Die Apex-Domain hat bereits andere DNS-Records → wir nutzen eine **Subdomain**. Arbeitstitel: `mealprep.dahlmann.family` (finaler Name offen, siehe §13).
- **Deployment:** Push auf `main` → GitHub Actions → `wrangler deploy`. **Nie manuell deployen.**
- **Lokal zuerst:** Änderungen erst lokal (`npm run dev`) zeigen, dann committen/pushen.
- **Schutz:** vorerst **PIN**, die als **Cloudflare-Secret** gesetzt wird (siehe §4).
- **Mandantenfähig** von Tag 1 (siehe §3).
- **Sprache:** UI komplett **Deutsch**, Code/Bezeichner/Commits **Englisch**.
- **GitHub:** GitHub CLI (`gh`) für Repo-, Issue-, PR-Arbeit verwenden.
- **Rechtliches:** Importierte Rezepte (Kochbuch, Size Zero, Instagram, KptnCook) sind **nur für den privaten Gebrauch** im jeweiligen Mandanten. Kein öffentliches Teilen, kein Katalog über Mandanten hinweg, kein automatisiertes Massen-Scraping. Quelle + Link/Seitenzahl immer mitspeichern.

---

## 3. Mandantenfähigkeit – Designentscheidung

### Begriffe
- **Tenant (Mandant) = Haushalt.** Beispiel: `dahlmann`. Später evtl. Eltern, Geschwister, Freunde.
- **Member = Person im Haushalt** (Erwachsener / Kind) mit eigenem Portionsfaktor und eigenen Abneigungen/Allergien.

### Betrachtete Optionen

| Option | Beschreibung | Bewertung |
|---|---|---|
| A. Shared DB, `tenant_id` pro Zeile | Eine D1-Datenbank, jede fachliche Tabelle hat `tenant_id` | ✅ **gewählt** – einfach, günstig, für < 50 Haushalte ideal |
| B. DB pro Tenant | Eine D1 pro Haushalt, dynamisch gebunden | ❌ Overkill, Migrationen × N, Bindings nicht dynamisch |
| C. Worker pro Tenant | Workers for Platforms | ❌ viel zu groß für den Zweck |

### Tenant-Auflösung
- **Primär über die Session**: Die PIN identifiziert den Tenant (jeder Tenant hat eine eigene PIN). Kein Tenant-Slug in der URL nötig.
- Optional später: Subdomain je Tenant (`{slug}.mealprep.dahlmann.family`) – Architektur so halten, dass `resolveTenant()` die einzige Stelle ist, die das entscheidet.

### Harte Regeln für Code
1. **Jede** fachliche Tabelle hat `tenant_id TEXT NOT NULL` + Index.
2. **Kein** direkter D1-Zugriff aus Routen. Alle Queries laufen über ein Repository/`db(tenantId)`-Helper, der `tenant_id` erzwingt.
3. Ausnahme: globale Stammdaten (`ingredients_catalog`, `units`) haben **kein** `tenant_id`, Tenants können sie aber per `tenant_ingredient_overrides` überschreiben.
4. Tests: Für jedes Repository ein Test „Tenant A sieht keine Daten von Tenant B".
5. Tenant-Secrets (z. B. Bring-Zugangsdaten) werden **verschlüsselt** in D1 gespeichert (AES-GCM, Schlüssel aus Secret `DATA_ENCRYPTION_KEY`).

---

## 4. Authentifizierung (Phase 1: PIN)

- PIN liegt **nie im Code**. Bootstrap über Secret:
  ```bash
  npx wrangler secret put TENANT_BOOTSTRAP   # JSON: [{"slug":"dahlmann","name":"Familie Dahlmann","pin":"######"}]
  npx wrangler secret put SESSION_SECRET
  npx wrangler secret put DATA_ENCRYPTION_KEY
  ```
  Beim ersten Start werden Tenants angelegt; in D1 wird nur ein **Hash** der PIN gespeichert (PBKDF2 via WebCrypto, Salt pro Tenant). PIN-Änderung später über Admin-Seite oder erneutes Secret.
- Login-Seite: große Ziffern-Tastatur (Tablet-tauglich, wie die Screenshots).
- Session: signiertes Cookie (HMAC, `HttpOnly`, `Secure`, `SameSite=Lax`), Laufzeit 30 Tage, enthält `tenantId` + optional `memberId`.
- **Brute-Force-Schutz:** Cloudflare Workers Rate Limiting Binding (z. B. 5 Versuche/Minute pro IP) + exponentielles Backoff pro Tenant.
- Middleware schützt **alle** Routen außer `/login`, `/assets/*`, `/health` und den signierten Bring-Export-Links (§8.3).
- **Phase 2 (optional):** Cloudflare Access (Zero Trust) mit Entra ID oder One-Time-PIN davorschalten. Code so bauen, dass ein `Cf-Access-Jwt-Assertion`-Header als alternative Identität akzeptiert werden kann.

---

## 5. Tech-Stack

| Bereich | Wahl |
|---|---|
| Runtime | Cloudflare Workers (TypeScript, `nodejs_compat`) |
| API | **Hono** |
| Frontend | React + Vite (Cloudflare Vite Plugin), Tailwind CSS, TanStack Query |
| Datenbank | **D1** (SQLite) mit `wrangler d1 migrations` |
| ORM/Query | Drizzle ORM (D1-Treiber) |
| Bilder | **R2** (Rezeptfotos, Buchseiten-Fotos für Import) |
| Cache/Rate-Limit | KV (kurzlebige Caches), Rate Limiting Binding |
| KI | Workers AI **oder** Anthropic API (Secret `ANTHROPIC_API_KEY`) für Rezept-Extraktion, Zutaten-Normalisierung, Begründungstexte – hinter Interface `LlmProvider` kapseln |
| Jobs | Cron Triggers (Wochenplan vorbereiten, Bring-Sync-Retry), optional Queues für Importe |
| Tests | Vitest + `@cloudflare/vitest-pool-workers` |
| CI/CD | GitHub Actions: lint → typecheck → test → `wrangler d1 migrations apply --remote` → `wrangler deploy` |

---

## 6. UX-Referenz (aus den Whipp-Screenshots)

### 6.1 Onboarding (pro Tenant, später unter „Profil › Vorlieben" editierbar)
Fortschrittsbalken oben, ein Schritt pro Screen, großer grüner „Weiter"-Button unten.

1. **Wo kaufst du ein?** – Kachelauswahl: EDEKA, REWE, Lidl, Kaufland, ALDI Süd, ALDI Nord, Netto, Penny, Norma, Globus. Mehrfachauswahl erlaubt, ein Hauptmarkt. Steuert Preisschätzung.
2. **Wie hoch ist dein Budget?** – Slider 20–100 €+ pro Woche (bei uns höher setzbar, z. B. bis 250 €), „Kochen für" (Personenzähler → eigentlich **Members** verwalten), Toggle „Kinderfreundliche Gerichte".
3. **Wie ernährst du dich?** – Chips:
   - Ernährung: Ich esse alles, Pescetarisch, Vegetarisch, Vegan, Keto
   - Einschränkungen: Low FODMAP, Halal, Koscher, Ohne Schwein, Ohne Rind, Ohne Lamm, Ohne Saatenöle
   - Allergien: Glutenfrei, Milchfrei, Nussallergie, Ohne Meeresfrüchte, Ohne Fisch
4. **Was ist dir wichtig?** – Chips: Mehr Protein, Gesund, Low Carb, Weniger Fett, Kalorienarm, Weniger Zucker, Ballaststoffreich, Entzündungshemmend, Weniger Fleisch, Mehr Fleisch, Schnell, Familienlieblinge, Soulfood, Vorkochen, Makro-Ziele.
5. **An welchen Tagen kochst du?** – Wochentag-Pills M D M D F S S, Hinweis „Mittagessen gibt's unter Profil › Vorlieben" (wir: Mahlzeiten-Slots Frühstück/Mittag/Abend pro Tag konfigurierbar).
6. **Was steht in deiner Küche?** – Illustrierte Küche, Geräte antippen: Herd, Backofen, Airfryer, Mikrowelle, (+ Thermomix, Slow Cooker, Grill, Mixer).
7. **Was magst du gar nicht?** – Suche + häufige Chips: Fisch, Meeresfrüchte, Rindfleisch, Lamm, Koriander, Pilze, Oliven, Gurken, Tomaten, Zwiebeln, Kapern, Tofu, Feta, Halloumi, Garnelen, Chorizo, Kokos, Erdnüsse, Chili, Eier. **Pro Member** einstellbar.
8. **Unser Extra: Favoriten & Entdecken**
   - Slider **„Bewährt ↔ Neues entdecken"** (Standard 60 % Favoriten / 40 % Neuvorschläge pro Woche).
   - Gewichtung je Favoriten-Quelle (KptnCook / therawberry / Size Zero / Jamie Oliver / Eigene).
   - „Inspiriert von"-Auswahl: Welche Lieblingsgerichte oder -quellen sollen den Stil der Neuvorschläge prägen (z. B. „schnell wie Jamie", „fit wie Size Zero")?
   - Freitextfeld **„Was wir sonst noch mögen"** (z. B. „asiatisch, Ofengerichte, cremige Saucen, keine Aufläufe") – fließt direkt in die Generierung ein.
9. **„Wir planen deine Woche"** – Lade-Screen mit Küchen-Illustration und wechselnden Statuszeilen („Wir berücksichtigen deine Vorlieben…", „Wir prüfen dein Budget…").

### 6.2 Wochenplan (Hauptansicht, Tablet-first, auch Handy)
- Header: Logo, Wochen-Navigation (‹ Nächste Woche › 7.–13. Dez), **Neu planen**, **Einkaufsliste (Badge mit Anzahl)**.
- Kennzahlen-Leiste:
  - **Budget**: `71,75 € / 90 €` + Ring „80 % verplant"
  - **Nährwerte**: Ø kcal pro Portion + Makros (Eiweiß / Kohlenhydrate / Fett in %)
  - **Supermarkt**: Logo des Hauptmarkts
- Liste je Tag: Wochentag + Datum links, Rezeptkarte mit Foto, Tags (Proteinreich, Soulfood, Familie, Gesund, Schnell…), Titel, Kurzbeschreibung, Zeit, „Für N", geschätzter Preis.
- Badge pro Karte: **„Favorit"** (mit Quelle) oder **„Neu für euch"** (System-Vorschlag) + optional „Inspiriert von …".
- Aktionen pro Karte: **Tauschen** (3 Alternativen: mind. 1 Favorit, mind. 1 Neuvorschlag; Freitext-Wunsch möglich, z. B. „lieber was mit Lachs"), **Sperren** (bleibt bei „Neu planen"), **Portionen ändern**, **Entfernen**, **Als gekocht markieren + Bewerten** (👍/👎, fließt in künftige Planung ein).
- Zusätzlich (unser Mealprep-Fokus): **„Vorkoch-Session"**-Ansicht – fasst Schritte mehrerer Gerichte zusammen (z. B. Sonntag: Reis für 3 Tage, Gemüse schnippeln, Sauce vorbereiten) mit Zeitplan.

### 6.3 Weitere Screens
- **Rezeptbibliothek**: Suche, Filter (Quelle, Tags, Zeit, Geräte, Favorit), Rezeptdetail mit Portionsrechner, Kochmodus (große Schrift, Schritt für Schritt, Display wach halten via Wake Lock API).
- **Import**: URL / Text / Foto(s) hochladen → KI-Vorschau → Korrigieren → Speichern.
- **Einkaufsliste**: gruppiert nach Supermarkt-Kategorien, abhakbar, „Habe ich schon" (Vorrat), Button **„An Bring! senden"** + Auto-Sync-Status.
- **Vorrat/Pantry**: Basics, die immer da sind (Salz, Öl, Gewürze) → werden nicht auf die Liste gesetzt.
- **Profil/Einstellungen**: Members, Vorlieben (= Onboarding-Schritte), Bring-Verbindung, PIN ändern.

### 6.4 Design
- Look an Whipp angelehnt, aber eigenständig: dunkles Waldgrün + Limettengrün als Akzent, viel Weißraum, große Touch-Targets (≥ 44 px), abgerundete Chips.
- Optimiert für **iPad im Querformat in der Küche**; responsive bis Smartphone.
- PWA: installierbar, Offline-Lesezugriff auf aktuellen Wochenplan und Rezepte.

---

## 6a. Neuvorschläge (System-generierte Gerichte)

Das System muss **jede Woche eigenständig neue Gerichte** liefern – nicht nur aus der Bibliothek auswählen.

**Geschmacksprofil (pro Tenant, automatisch gepflegt):**
- Aus der Bibliothek abgeleitet: häufige Hauptzutaten, Küchenstile, Garmethoden, typische Zeit, Makro-Verteilung, Quellen.
- Gewichtet nach Signalen: Favorit ★, 👍/👎, „gekocht"-Häufigkeit, Tausch-Verhalten (oft weggetauschte Muster werden abgewertet).
- Explizit: Onboarding-Angaben + Freitext „Was wir sonst noch mögen".
- Gespeichert als strukturiertes JSON (`taste_profiles`) und im Einstellungsbereich **sichtbar und editierbar** („Das glauben wir über euren Geschmack" – Einträge löschen/ändern).

**Generierung:**
1. Planer bestimmt Anzahl offener Slots für Neuvorschläge (Slider „Bewährt ↔ Neues").
2. Prompt an `LlmProvider` mit: harten Constraints (Allergien, Abneigungen aller Members, Ernährungsform, Geräte, Zeit pro Tag), Zielen, Restbudget, Geschmacksprofil, 3–5 Lieblingsrezepten als Stil-Beispiele, bereits geplanten Gerichten (Abwechslung, Zutaten-Überlappung nutzen), Saison.
3. Ausgabe als **strikt strukturiertes Rezept-JSON** (Zod-Schema wie Import), Zutaten **auf `ingredients_catalog` gemappt** – nötig für Preise, Nährwerte, Einkaufsliste und Bring!.
4. **Validierung nach der Generierung** (nie der KI vertrauen): harte Filter erneut deterministisch prüfen, Nährwerte und Preis aus dem Katalog nachrechnen. Verstoß → verwerfen und neu generieren (max. 2 Versuche), sonst Favorit einsetzen.
5. Gespeichert als Rezept mit `source = 'generated'`, Status `suggested`. Bild: Platzhalter-Illustration nach Kategorie (optional später KI-Bild).
6. Lebenszyklus: Wird ein Neuvorschlag gekocht und 👍 bewertet → Angebot „In Favoriten übernehmen". Nicht gekochte/👎 Vorschläge werden nach einigen Wochen archiviert und fließen als Negativsignal ins Profil.

**Pool-Strategie für Geschwindigkeit/Kosten:** Ein Cron-Job generiert vorab (z. B. Freitagnacht) einen Vorrat von ~10–15 passenden Neuvorschlägen pro Tenant, aus dem Planer und „Tauschen" sofort bedienen. Live-Generierung nur bei Freitext-Wünschen.

## 7. Planungs-Engine

Ziel: deterministisch, nachvollziehbar, schnell. KI erzeugt Neuvorschläge (§6a), die **Auswahl und Kombination** macht die Engine.

0. **Kandidaten-Pool** = Bibliotheksrezepte + vorgenerierte Neuvorschläge. Verhältnis gemäß Slider „Bewährt ↔ Neues" (Ziel-Anteil, kein starres Muss: reicht ein Pool nicht, wird mit dem anderen aufgefüllt).

1. **Harte Filter** (Rezept fliegt raus): Ernährungsform, Einschränkungen, Allergien, Abneigungen *aller* mitessenden Members, fehlende Geräte, max. Zubereitungszeit für den Tag.
2. **Scoring** (gewichtete Summe, Gewichte pro Tenant konfigurierbar):
   - Ziele aus „Was ist dir wichtig?" (Protein, kcal, Low Carb …)
   - Favorit/Bewertung, Quellen-Gewichtung, **Ähnlichkeit zum Geschmacksprofil** (gilt auch für Neuvorschläge)
   - Abwechslung: Strafpunkte für Wiederholung in den letzten N Wochen, gleiche Hauptzutat an Folgetagen, gleiche Küche
   - **Zutaten-Überlappung** innerhalb der Woche (z. B. halbe Packung Feta Mo + Do) → weniger Reste, günstiger
   - Saisonalität (optional)
   - Kinderfreundlichkeit, wenn aktiviert
3. **Budget-Constraint**: Greedy + lokale Verbesserung (Swap-Suche), bis Summe ≤ Budget. Packungsgrößen berücksichtigen (Kosten = angebrochene Packungen, nicht nur Gramm).
4. **Mealprep-Logik**: Wenn „Vorkochen" aktiv → Rezepte mit `meal_prep_friendly`/`keeps_days ≥ 2` bevorzugen, Doppelportionen für Folgetag (Reste-Mittagessen) einplanen.
5. **Neu planen** respektiert gesperrte Gerichte. **Seed** speichern, damit ein Plan reproduzierbar ist.
6. Jede Karte bekommt eine kurze Begründung „Warum dieses Gericht?" (z. B. „Ähnlich wie euer Lieblings-Lachs von therawberry, nutzt den Rest Feta vom Dienstag").

Engine als **reines TypeScript-Modul** ohne Cloudflare-Abhängigkeiten (`packages/planner`), vollständig unit-getestet.

---

## 8. Einkaufsliste & Bring!-Integration

### 8.1 Liste erzeugen
1. Alle Zutaten der geplanten Gerichte × Portionsfaktor (Members) sammeln.
2. **Normalisieren**: kanonische Zutat (`ingredients_catalog`), Einheit umrechnen (g/kg, ml/l, EL/TL, Stück, Bund, Dose).
3. Gleiche Zutaten zusammenfassen, auf sinnvolle Einkaufsmengen/Packungsgrößen runden.
4. Vorrat abziehen.
5. Supermarkt-Kategorie zuordnen (Obst & Gemüse, Kühlregal, Fleisch & Fisch, Trockenware, Gewürze …).

### 8.2 Bring! – automatischer Sync (Primärweg)
Bring! hat **keine offizielle öffentliche Listen-API**. Wir nutzen die inoffizielle REST-API, wie sie die Open-Source-Bibliothek **`node-bring-api`** (bzw. die Home-Assistant-Integration `bring-api`) implementiert. **Header, Endpunkte und API-Key von dort übernehmen und in `src/integrations/bring/client.ts` kapseln** – nichts raten.

Ablauf:
- Login mit E-Mail + Passwort des Bring!-Accounts → Access-Token + `bringListUUID` (Token cachen, Refresh behandeln).
- Listen des Accounts laden → im UI die **gemeinsame Familienliste** auswählen.
- Artikel hinzufügen: `name` = Bring!-Artikelname, `specification` = Menge (z. B. „500 g", „2 Stück").
- **Artikelnamen-Mapping**: Bring! erkennt deutsche Katalognamen („Tomaten", „Milch", „Hähnchenbrust") mit Icons. Pro Zutat ein Feld `bring_name` pflegen; Fallback = Zutatenname.
- **Idempotenz**: Tabelle `bring_sync_items` merkt sich, welche Artikel *wir* für welche Woche gesetzt haben. Bei erneutem Sync/Neu planen nur eigene Artikel aktualisieren/entfernen; manuell von uns in Bring! ergänzte Artikel nie anfassen.
- **Auto-Sync**: nach „Plan bestätigen" sofort, bei Planänderungen debounced (z. B. 30 s). Fehler → Retry per Cron, Status im UI („Zuletzt synchronisiert 14:02", „Fehler – erneut versuchen").
- Zugangsdaten verschlüsselt pro Tenant (§3). Robust gegen API-Änderungen: klarer Fehler im UI + Fallback §8.3.

### 8.3 Fallback: offizieller Bring!-Import
Bring! bietet offiziell den **Rezept-Import per Deeplink/Widget**, der eine öffentlich erreichbare Seite oder JSON mit schema.org-`Recipe` liest.
- Da unsere Seite PIN-geschützt ist, erzeugen wir **signierte, kurzlebige Export-URLs** (`/export/bring/{token}`, 24 h gültig, kein PIN nötig), die die Wochen-Einkaufsliste als schema.org-`Recipe` (Zutatenliste) ausliefern.
- Button „In Bring! öffnen" erzeugt den Deeplink zu diesem Export.
- Details zum Format: Bring! Import Dev Guide (Web-to-App- und App-to-App-Integration).

---

## 9. Rezept-Import

Gemeinsame Pipeline: **Quelle → Rohdaten → Extraktion → Normalisierung → Review → Speichern**.

- **URL (generisch)**: HTML laden, `application/ld+json` mit `@type: Recipe` parsen; Fallback Microdata; Fallback KI auf bereinigtem Text.
- **KptnCook**: Share-Link einfügen; falls die Seite strukturierte Daten liefert → Parser, sonst Text/Screenshot-Weg. Kein Login-Scraping des KptnCook-Accounts.
- **Instagram (therawberry)**: Instagram blockiert Server-Abrufe zuverlässig → **Caption-Text kopieren und einfügen** oder **Screenshots hochladen**; KI extrahiert Zutaten/Schritte. Post-URL als Quelle speichern.
- **Size Zero**: Screenshots/Fotos aus der App → KI-Vision-Extraktion. Programm-Phase/Woche als Tag speichern.
- **Jamie Oliver Kochbuch**: Foto(s) der Buchseite → KI-Vision → Rezept. Buchtitel + Seitenzahl als Quelle.
- **Review-Schritt ist Pflicht**: Nutzer sieht erkannte Zutaten mit Mengen/Einheiten, kann korrigieren, Tags vergeben, Foto wählen.
- Nährwerte: aus Quelle übernehmen, sonst aus `ingredients_catalog` (Nährwerte pro 100 g) berechnen und als „geschätzt" markieren.
- Preise: pro Tenant + Supermarkt editierbare Preis-Schätzung je Zutat/Packung (Seed-Werte mitliefern). **Kein Scraping von Supermarkt-Webseiten.** Preise im UI immer als „ca." kennzeichnen.

KI-Ausgabe immer als **striktes JSON** gegen ein Zod-Schema validieren; bei Fehler einmal mit Fehlermeldung nachfragen, dann manuell.

---

## 10. Datenmodell (Startpunkt)

```
tenants(id, slug, name, pin_hash, pin_salt, created_at)
members(id, tenant_id, name, kind[adult|child], portion_factor, avatar)
member_preferences(member_id, tenant_id, dislikes_json, allergies_json)
tenant_settings(tenant_id, stores_json, main_store, weekly_budget_cents,
                diet, restrictions_json, goals_json, cook_days_json,
                meal_slots_json, equipment_json, source_weights_json,
                kid_friendly, planner_weights_json)

recipes(id, tenant_id, title, description, source[kptncook|instagram|sizezero|jamie|web|own|generated],
        status[library|suggested|archived], inspired_by_recipe_ids_json, generation_meta_json,
        source_ref, source_url, image_r2_key, servings, prep_min, cook_min,
        kcal, protein_g, carbs_g, fat_g, nutrition_estimated,
        meal_prep_friendly, keeps_days, kid_friendly, favorite,
        equipment_json, created_at, updated_at)
recipe_ingredients(id, tenant_id, recipe_id, ingredient_id, raw_text, qty, unit, note, optional)
recipe_steps(id, tenant_id, recipe_id, position, text, timer_sec)
recipe_tags(tenant_id, recipe_id, tag)
recipe_ratings(id, tenant_id, recipe_id, member_id, rating, cooked_at)
taste_profiles(tenant_id, profile_json, free_text_likes, updated_at)
plan_feedback(id, tenant_id, plan_entry_id, action[swapped|removed|locked|cooked], reason, at)

ingredients_catalog(id, name, synonyms_json, category, default_unit,
                    bring_name, kcal_100g, protein_100g, carbs_100g, fat_100g,
                    tags_json)            -- global
tenant_ingredient_overrides(tenant_id, ingredient_id, bring_name, package_size, package_unit)
prices(tenant_id, store, ingredient_id, package_size, package_unit, price_cents, updated_at)
pantry_items(tenant_id, ingredient_id, always_in_stock)

meal_plans(id, tenant_id, week_start, seed, status[draft|confirmed], budget_cents, created_at)
meal_plan_entries(id, tenant_id, plan_id, date, slot, recipe_id, servings, locked, cooked)
shopping_lists(id, tenant_id, plan_id, generated_at)
shopping_list_items(id, tenant_id, list_id, ingredient_id, qty, unit, category, checked, source_recipe_ids_json)

bring_connections(tenant_id, email_enc, password_enc, user_uuid, list_uuid, token_enc, token_expires_at)
bring_sync_items(tenant_id, plan_id, bring_name, specification, synced_at)
bring_sync_log(id, tenant_id, at, status, message)
import_jobs(id, tenant_id, kind, status, input_r2_keys_json, result_json, error, created_at)
```

---

## 11. Projektstruktur

```
/
├─ CLAUDE.md
├─ wrangler.jsonc               # D1, R2, KV, Rate Limit, AI, Cron, Assets
├─ migrations/                  # wrangler d1 migrations
├─ src/
│  ├─ worker/                   # Hono-App (Entry: index.ts)
│  │  ├─ middleware/            # auth, tenant, rateLimit, errors
│  │  ├─ routes/                # auth, recipes, import, plans, shopping, bring, settings, export
│  │  ├─ db/                    # drizzle schema + tenant-scoped repositories
│  │  ├─ integrations/bring/    # client.ts, mapper.ts, sync.ts
│  │  ├─ import/                # jsonld.ts, llm-extract.ts, normalize.ts
│  │  ├─ llm/                   # LlmProvider-Interface, workers-ai.ts, anthropic.ts
│  │  └─ cron.ts
│  ├─ planner/                  # reine Planungs-Engine (keine CF-Imports)
│  ├─ suggestions/              # Geschmacksprofil, Prompt-Bau, Generierung, Validierung
│  ├─ shared/                   # Zod-Schemas & Typen (Frontend + Backend)
│  └─ web/                      # React-App (Vite)
│     ├─ routes/                # login, onboarding/*, week, recipes, import, shopping, settings
│     ├─ components/
│     └─ styles/
├─ seed/                        # ingredients_catalog, Preis-Startwerte, Bring-Namen
└─ test/
```

---

## 12. Befehle

```bash
npm install
npm run dev                         # Vite + Worker lokal (Cloudflare Vite Plugin)
npm run test                        # Vitest (Workers-Pool)
npm run typecheck
npm run lint
npx wrangler d1 migrations create mealprep <name>
npx wrangler d1 migrations apply mealprep --local
npm run seed:local                  # Katalog + Demo-Tenant lokal
```
Lokale Secrets in `.dev.vars` (gitignored), Beispiel in `.dev.vars.example`.

---

## 13. Offene Entscheidungen (vor Phase 1 klären, nicht selbst festlegen)

1. Finale Subdomain (`mealprep.` / `essen.` / `kochen.dahlmann.family`) und App-Name.
2. Eine PIN pro Haushalt oder zusätzlich Member-Auswahl nach Login („Wer kocht?")?
3. KI-Provider: Workers AI (alles bei Cloudflare) oder Anthropic API (bessere Extraktion aus Fotos und deutlich bessere Rezept-Generierung)? Die KI ist jetzt Kernfunktion, nicht nur Import-Hilfe.
4. Welcher Bring!-Account/welche Liste ist die Familienliste?
5. Budget-Obergrenze und Standard-Mahlzeiten (nur Abendessen oder auch Mittag/Meal-Prep-Lunch)?

---

## 14. Roadmap

**Phase 0 – Fundament**
Repo, wrangler.jsonc, D1/R2/KV, CI/CD, PIN-Login, Tenant-Middleware, Tenant-Isolationstests.

**Phase 1 – Rezepte**
Datenmodell, Bibliothek, Detail + Kochmodus, manuelles Anlegen, URL-Import (JSON-LD), Zutatenkatalog + Normalisierung.

**Phase 2 – Onboarding & Planung**
Onboarding-Flow (§6.1), Planungs-Engine (§7), Wochenplan-Ansicht (§6.2), Tauschen/Sperren/Neu planen.
**Neuvorschläge (§6a) gehören in diese Phase**, nicht später – ohne sie ist der Plan bei kleiner Bibliothek leer. Geschmacksprofil, Vorab-Generierung per Cron, Validierung, „In Favoriten übernehmen".

**Phase 3 – Einkaufsliste & Bring!**
Liste generieren, Vorrat, Bring!-Sync mit Idempotenz, Fallback-Export, Sync-Status.

**Phase 4 – KI-Import**
Text-, Screenshot- und Buchseiten-Import (Instagram, Size Zero, Jamie Oliver, KptnCook) mit Review-Screen.

**Phase 5 – Feinschliff**
Preise je Supermarkt, Nährwert-Dashboard, Vorkoch-Session, Bewertungen → Lernen, PWA/Offline, zweiter Tenant als Praxistest.

---

## 15. Arbeitsweise für Claude

- **Erst planen, dann bauen**: Bei Aufgaben > 1 Datei kurz Plan (Dateien, Schritte) nennen.
- Kleine, fokussierte Commits (Conventional Commits: `feat:`, `fix:`, `chore:` …).
- **Jede Query tenant-scoped** – wenn du eine Query ohne `tenant_id` schreibst, ist das ein Bug.
- Keine Secrets, PINs, Passwörter oder Tokens in Code, Logs, Commits oder Fehlermeldungen.
- Eingaben an API-Grenzen mit **Zod** validieren; gleiche Schemas im Frontend nutzen.
- Fehler nutzerfreundlich auf Deutsch anzeigen, technisch im Log (ohne personenbezogene Daten).
- Barrierearm: semantisches HTML, Fokus-Styles, Kontrast AA.
- Neue Abhängigkeiten nur mit Begründung; Workers-Kompatibilität prüfen.
- Unsicher bei inoffiziellen APIs (Bring!, KptnCook)? **Nachfragen oder Referenzimplementierung lesen, nicht raten.**

### Definition of Done
- [ ] Läuft lokal (`npm run dev`) und wurde im Browser geprüft (Tablet- und Handy-Breite)
- [ ] Typecheck, Lint, Tests grün; neue Logik hat Tests (Planner: Unit-Tests Pflicht)
- [ ] Tenant-Isolation für neue Tabellen/Repositories getestet
- [ ] Migration vorhanden und lokal angewendet
- [ ] UI-Texte auf Deutsch
- [ ] Keine Secrets im Diff
