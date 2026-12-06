# Product

<!-- impeccable:product-schema 1 -->

> Stand: aus CLAUDE.md, README.md und dem Code abgeleitet. Die erste Rückfrage dazu blieb am 6.12.2026 unbeantwortet.
> Zeilen mit **(abgeleitet)** sind nicht bestätigt und dürfen ohne Rückfrage korrigiert werden.
> Bestätigt am 6.12.2026: Die Wochenseite zeigt „Heute neben Woche“ (aus fünf Entwürfen gewählt), mit einer kompakten Wochenübersicht und der Antwort auf „Was gibt es heute?“.

## Platform

web

## Users

- Familie Dahlmann: ein Haushalt mit Erwachsenen und Kindern, privat, deutschsprachig. Die App ist mandantenfähig; weitere Haushalte (Eltern, Geschwister, Freunde) sind möglich, aber noch nicht aktiv.
- Geplant wird einmal pro Woche, gekocht an den Kochtagen, eingekauft mit der gemeinsamen Bring!-Liste.
- Geräte **(abgeleitet)**: iPad im Querformat in der Küche ist laut CLAUDE.md das Hauptgerät. Das Handy dient unterwegs für Einkaufsliste und Rezept-Import (Teilen aus Instagram/KptnCook). Gepflegt und geplant wird auch am Rechner; die bisherigen Screenshots stammen aus Edge am Desktop.

## Product Purpose

Die Woche einer Familie in einem Durchgang planen: Gerichte für die Kochtage, die Einkaufsliste dazu und der Abgleich mit Bring!. Erfolg heißt: Die Woche steht in wenigen Minuten, passt zu Budget, Vorlieben und Geräten, und beim Kochen muss niemand mehr suchen.

## Positioning

Der Plan mischt die eigenen Lieblingsgerichte (KptnCook, therawberry, Size Zero, Jamie Oliver, eigene Rezepte) mit neuen Vorschlägen, die das System im Stil dieser Favoriten selbst erzeugt. Die Favoriten sind zugleich Rezeptquelle und Geschmacksprofil.

## Operating Context

- Wochenplan: Budget, Nährwerte, Hauptmarkt mit Filiale, je Kochtag ein Gericht mit Bild, Zeit, Portionen, Preis und Begründung. Aktionen: tauschen, sperren, Portionen, entfernen, gekocht + bewerten, neu planen lassen oder selbst planen.
- Kochen: Kochmodus mit großer Schrift, Schritt für Schritt, Display bleibt an; Vorkoch-Session über mehrere Gerichte.
- Einkauf: Liste nach Supermarkt-Kategorien, abhaken, Vorrat, Senden an Bring!.
- Rezepte: Bibliothek, Import per Link, Text oder Foto mit Pflicht-Kontrolle, eigenes Formular.
- Fitness: Rechner und Eiweiß-Tagesplan je erwachsenem Mitglied.
- Einrichtung: Assistent in neun Schritten, später unter Profil änderbar.
- Küche als Umgebung: Tablet steht, Hände sind nass oder belegt, Blick aus Armlänge und weiter.

## Capabilities and Constraints

- Cloudflare Workers (Free-Plan), Hono, D1, React + Vite, Tailwind CSS 4, TanStack Query. PWA mit Offline-Lesezugriff auf Wochenplan und Rezepte.
- Oberfläche komplett Deutsch; Code und Bezeichner Englisch.
- Touch-Ziele mindestens 44 px. Tablet quer zuerst, responsiv bis Smartphone.
- Preise sind Schätzungen und werden immer mit „ca.“ gezeigt. Nährwerte aus dem Katalog gelten als geschätzt.
- Rezeptbilder: Fotos aus der Quelle oder KI-Bilder (896 × 672, Tageskontingent). Importierte Rezepte sind privat je Haushalt.
- Keine neuen Abhängigkeiten ohne Begründung; keine kostenpflichtigen Dienste.
- Offen: endgültiger App-Name (Arbeitstitel „Mealprep“).

## Brand Commitments

- CLAUDE.md §6.4: „Look an Whipp angelehnt, aber eigenständig: dunkles Waldgrün + Limettengrün als Akzent, viel Weißraum, große Touch-Targets, abgerundete Chips.“ Diese Farbfamilie gilt als verbindlich, bis sie ausdrücklich aufgehoben wird.
- Supermarkt-Logos sind die Originale (Wikimedia Commons, gemeinfrei) und werden nicht umgefärbt.
- Ton: Du-Form in der Mehrzahl („eure Woche“), knapp und freundlich, keine Werbesprache.

## Evidence on Hand

- Echte Inhalte im Live-Haushalt: Rezepte mit Fotos oder KI-Bildern, Wochenpläne, Einkaufslisten, Bring!-Verbindung.
- Zehn Supermarkt-Logos unter `src/web/assets/stores/`.
- Whipp-Screenshots als Ablauf-Referenz im Projektordner (`msedge_*.png`), nicht als Vorlage zum Kopieren.
- Nicht vorhanden: eigenes Logo oder Wortmarke über das Text-Logo hinaus, eigene Illustrationen, Markenschrift.

## Product Principles

1. Die Woche zuerst: Der Plan ist die Startseite, alles andere dient ihm.
2. Das Essen zeigt sich selbst: Bild und Titel des Gerichts tragen die Seite, nicht die Bedienelemente.
3. Nachvollziehbar statt magisch: Jedes Gericht sagt, warum es im Plan steht; Preise und Nährwerte sind als Schätzung erkennbar.
4. Küchentauglich: aus Armlänge lesbar, mit einem Finger bedienbar, nichts Wichtiges nur per Hover.
5. Ehrlich bei Grenzen: Wenn Bring!, Instagram oder die KI nicht antworten, steht das da, mit dem nächsten Schritt.

## Accessibility & Inclusion

Kontrast nach WCAG AA, sichtbarer Tastaturfokus, semantisches HTML, `prefers-reduced-motion` wird beachtet.
