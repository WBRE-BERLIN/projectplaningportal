# Takto

Kollaborative Software für Bauterminpläne. Kontext, Glossar und Regeln stehen in [`CLAUDE.md`](CLAUDE.md),
die Stack-Entscheidung in [`docs/adr/0001-stack-shared-hosting.md`](docs/adr/0001-stack-shared-hosting.md).

## Aufbau

| Pfad | Inhalt |
|---|---|
| `apps/api` | Laravel-13-Backend (PHP, MariaDB). `public/` ist das Stammverzeichnis des Webservers. |
| `apps/web` | Web-Frontend (React, TypeScript, Vite). Baut nach `apps/api/public/app/`. |
| `packages/ui` | Takto UI Kit: Tokens, CSS-Klassen, Komponenten-Beispiele. |
| `packages/scheduling` | Vertrag (Typen) der Netzplan-Engine und gemeinsame Test-Fixtures. Engine noch nicht umgesetzt. |

## Lokal starten

Voraussetzungen: PHP ≥ 8.3 mit Composer, Node ≥ 22.

```bash
npm install
npm run build
```

```bash
cd apps/api && composer install && cp .env.example .env && php artisan key:generate && touch database/database.sqlite && php artisan migrate
```

```bash
cd apps/api && php artisan serve
```

Danach läuft die Anwendung unter `http://localhost:8000`. Für die Frontend-Entwicklung mit Hot Reload: `npm run dev`.

## Tests

```bash
npm run typecheck && npm test
```

```bash
cd apps/api && php artisan test
```

## Erste Organisation anlegen

Es gibt keine offene Registrierung. Die erste Organisation und ihre erste Admin-Einladung entstehen per Kommando;
der ausgegebene Link führt zur Kontoerstellung (Microsoft oder Passwort):

```bash
cd apps/api && php artisan takto:create-organization "Name der Firma" admin@firma.example
```

Lokal werden E-Mails nicht versendet, sondern in `apps/api/storage/logs/laravel.log` geschrieben.

## Stand

Vorhanden: Anmeldung (Microsoft und Passwort), Organisationen mit Wechsel, Rollen, Einladungen für Interne und Externe,
Mitgliederverwaltung. Projekte, Terminpläne und Vorgänge (Sammelvorgänge, Meilensteine)
als bearbeitbare Liste mit Änderungsprotokoll. Abhängigkeiten (EA, AA, EE, AE mit Versatz) und die Netzplan-Engine
in TypeScript und PHP: Endtermine, Gesamt- und freier Puffer, kritischer Pfad, Zykluserkennung, Montag bis Freitag
als Arbeitstage. Arbeitskalender je Projekt (Feiertage je Bundesland, Arbeitstage, arbeitsfreie Zeiten), Gewerke mit Farben
und die Gantt-Ansicht (verschieben, Dauer ziehen, verknüpfen). Export als PDF (Gantt) und Excel, Vertragstermine mit Warnung,
Filter nach Gewerk, Bezeichnung und kritischem Pfad, „Passwort vergessen“. Damit ist Phase 1 vollständig.
Aus Phase 2: Basispläne mit Soll-Ist-Vergleich, Fortschritt je Vorgang, Freigabe von Projekten für Externe,
Statusmeldungen mit Fotos und Störungsgrund, Tickets für Gewerke, Benachrichtigungen in der App und per E-Mail.
Der Plan hat drei Ansichten: Bereiche (Standard, eine Zeile je Bauabschnitt oder Geschoss), Gantt und Tabelle.
Seit 1.0 „Kovač“ ist „Bereiche“ eine Planfläche, die sich wie Koppla bedient: Klick öffnet die Seitenleiste, Doppelklick auf eine freie Stelle legt an, Rechtsklick öffnet das Menü, ein Rahmen wählt mehrere Karten, die Punkte an Anfang und Ende einer Karte verknüpfen. Unter „Mehr“ stehen Ansichten, Export, Kalender, „Plan wiederherstellen“ (Planungsstände), der Planungsmodus mit Varianten, Sequenzen und die Liste der Tastaturkürzel. Anlegen und Löschen lassen sich zurücknehmen; Löschen ist nirgends mehr ein Knopf.

Seit 1.1 „Deisler“ gibt es die Fertigmeldung (ein Unternehmen meldet fertig, die Planung bestätigt), Dateien am Vorgang, Zeilen zum Ziehen und Rückgängig für Zeilenänderungen.

Seit 1.3 „Sverrisson“ gibt es Mitglieder und Gäste mit Rechten je Projekt (Management, Teams/Firmen, Einzelschalter; `docs/adr/0004-members-guests-and-project-rights.md`), die Projektübersicht als Kacheln, den Import aus MS Project (XML) und ein Beispielprojekt.

Seit 1.4 „Horr“ liest der Import auch `.mpp`-Dateien (Project 2010 und neuer; `docs/adr/0005-reading-mpp-files.md`).
Seit 1.5 „Kliemann“ übernimmt er den Kalender der Datei, und es gibt die Planprüfung und Vorschläge für den nächsten Vorgang (`docs/adr/0006-plan-check-and-suggestions.md`).
Seit 1.6 „Sidka“ gibt es die Hilfe und die Oberfläche auf Deutsch, Englisch und Türkisch (`docs/adr/0007-help-and-languages.md`).

Seit 1.2 „Rekdal“ arbeitet Takto auf dem Handy auch ohne Netz: Der zuletzt geladene Stand bleibt lesbar, Fortschritt und Statusmeldungen werden nachgesendet. Dazu eine eigene Handy-Oberfläche mit Leiste unten (siehe `docs/adr/0003-offline-in-the-browser.md`). Die dunkle Symbolleiste gilt auf allen Seiten. Das Gantt wird wie die Planfläche bedient (Seitenleiste, Menü, Anlegen per Doppelklick). Sequenz-Editor mit Zeitachse und Gewerkeliste; Standardsequenzen (Rohbau Regelgeschoss, Steildach, Fassade, Innenausbau Wohnung, Bad, Estrich und Bodenbelag) auf Knopfdruck.
Mehrere arbeiten gleichzeitig im selben Plan (Abfrage alle paar Sekunden, Anzeige wer da ist), auf dem Handy gibt es die Ansicht „Baustelle“, und Takto lässt sich als App installieren. Projekte lassen sich duplizieren. In der Ansicht „Bereiche“ zeigen Pfeile die Abhängigkeiten, Bereiche lassen sich zuklappen, die Karten lassen sich nach Gewerk, Status oder Soll-Ist färben, Wartezeiten sind schraffiert, eigene Änderungen lassen sich zurücknehmen, und unter dem Plan steht die Auslastung je Kalenderwoche. Änderungen durch Ziehen erscheinen sofort, weil die Engine im Browser vorrechnet. Standardgewerke lassen sich per Knopf anlegen; sie kennen ihre übliche Trocken- oder Aushärtezeit, und Takto schlägt sie am Vorgang vor. Meilensteine stehen auf der Kopflinie ihres Bereichs oder in der Zeile „Ereignisse“, und von der Warnung zu einem verletzten Vertragstermin führt ein Klick zur Stelle im Plan.
Noch nicht vorhanden: Push-Benachrichtigungen, Offline-Modus. Das Deployment auf all-inkl läuft: [`docs/deployment.md`](docs/deployment.md).
