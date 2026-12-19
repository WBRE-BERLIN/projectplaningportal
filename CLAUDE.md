# CLAUDE.md

Diese Datei gibt Claude (und anderen Entwickler:innen) den Kontext für dieses Projekt.
Bitte vor jeder größeren Änderung lesen und bei Architekturentscheidungen aktuell halten.

## Projektüberblick

Wir bauen **Takto**, eine kollaborative Web- und Mobile-Software für **Bauterminpläne**
(Terminplanung, Steuerung und Reporting von Bauprojekten).

Zielgruppen: Generalunternehmer, Generalplaner, Projektentwickler, Architekt:innen
sowie die Gewerke/Nachunternehmer auf der Baustelle.

Kernversprechen:
1. Terminpläne schnell und verständlich erstellen, auch für Nicht-Terminplaner.
2. Fortschritt in Echtzeit von der Baustelle erfassen (auch offline).
3. Risiken früh sehen: Soll-Ist, kritischer Pfad, Wirkketten, Kollisionen.
4. Projekte aus Firmenstandards starten statt bei null.
5. Lückenlose, nachvollziehbare Projekthistorie.

Wichtig: Das ist ein **eigenes Produkt**. Bestehende Marktprodukte dienen nur als
Orientierung für den Funktionsumfang. Keine Texte, Logos oder Screenshots von
Wettbewerbern übernehmen; Name, Logo und Wortlaut bleiben die von Takto.

Ausnahme seit Release 1.0: **Aufbau und Bedienung der Planfläche folgen Koppla**
(Zeilen je Ebene, Karten, Meilenstein-Flaggen, Seitenleiste, Kontextmenüs, Kürzel).
Wer Koppla kennt, soll Takto ohne Einweisung bedienen können. Laut Auftraggeber ist
das mit Koppla abgestimmt; wo das Koppla-Layout und das UI Kit sich widersprechen,
gilt auf der Planfläche das Koppla-Layout.

## Fachbegriffe (Glossar)

Im Code werden englische Bezeichner verwendet, in der UI deutsche Begriffe.

| UI (Deutsch)          | Code (Englisch)      | Bedeutung |
|-----------------------|----------------------|-----------|
| Projekt               | `Project`            | Ein Bauvorhaben |
| Terminplan            | `Schedule`           | Eine Planvariante innerhalb eines Projekts (mehrere pro Projekt möglich) |
| Vorgang               | `Task`               | Arbeitspaket mit Start, Ende, Dauer, Gewerk |
| Sammelvorgang         | `TaskGroup`          | Hierarchische Gruppierung (z. B. Bauabschnitt, Geschoss) |
| Meilenstein           | `Milestone`          | Vorgang mit Dauer 0, optional vertraglich bindend |
| Abhängigkeit          | `Dependency`         | Verknüpfung zweier Vorgänge (EA, AA, EE, AE) mit Versatz |
| Gewerk                | `Trade`              | Ausführende Fachrichtung / Nachunternehmer |
| Gewerkesequenz        | `TradeSequence`      | Wiederverwendbare Vorgangsabfolge, zentral änderbar |
| Projektstandard       | `Template`           | Firmenweite Vorlage für Projekte/Pläne |
| Puffer                | `Float`              | Gesamtpuffer / freier Puffer aus der Netzplanberechnung |
| Kritischer Pfad       | `CriticalPath`       | Vorgänge ohne Gesamtpuffer |
| Statusmeldung         | `StatusReport`       | Fortschritt/Problem von der Baustelle (Checkliste, Foto, Text) |
| Ticket                | `Ticket`             | Aufgabe/Nacharbeit, einem Gewerk zugewiesen |
| Basisplan             | `Baseline`           | Eingefrorener Soll-Stand für den Soll-Ist-Vergleich |
| Kalender              | `WorkCalendar`       | Arbeitstage, Feiertage (bundeslandabhängig), Betriebsferien |
| Takt                  | `Takt`               | Lean: Taktbereich und Taktzeit (spätere Phase) |

## Funktionsumfang und Ausbaustufen

### Phase 1 – MVP (Planung)
- Projekte, Terminpläne, Vorgänge, Sammelvorgänge, Meilensteine anlegen
- Gantt-Ansicht mit Drag & Drop (verschieben, Dauer ziehen, verknüpfen)
- Abhängigkeiten: Ende-Anfang, Anfang-Anfang, Ende-Ende, Anfang-Ende, jeweils mit Versatz (positiv/negativ)
- Arbeitskalender mit deutschen Feiertagen pro Bundesland
- Netzplanberechnung (Vorwärts-/Rückwärtsrechnung), Gesamt- und freier Puffer, kritischer Pfad
- Gewerke verwalten und Vorgängen zuordnen, Farbcodierung nach Gewerk
- Export als PDF (Gantt) und XLSX
- Benutzer, Organisationen, Rollen (Admin, Planer, Bearbeiter, Leser, Gewerk)

### Phase 2 – Steuerung & Kollaboration
- Echtzeit-Zusammenarbeit im selben Plan (Presence, Live-Updates, Konfliktbehandlung)
- Basispläne und Soll-Ist-Vergleich (verzögert / im Plan / voraus)
- Fortschrittserfassung in % oder über Checklisten
- Statusmeldungen mit Fotos und Kommentaren
- Ticketsystem für Gewerke (Aufgaben, Nacharbeiten, Mängel)
- Mobile App (iOS/Android) mit **Offline-Modus** und späterer Synchronisation
- Gewerke/Nachunternehmer per Einladungslink mit eingeschränkten Rechten
- Benachrichtigungen (In-App, E-Mail, Push)

### Phase 3 – Analyse & Risiko
- Wirkkettenanalyse: „Was passiert, wenn Vorgang X um n Tage rutscht?“, betroffene Vorgänge und Meilensteine sowie verbleibender Puffer
- Kollisionserkennung: Vertragstermine verletzt, Überlastung der Tagesbesetzung, fehlende Vorgänger an Schnittstellen
- Planungsmodus / Szenarien: mehrere Planvarianten pro Projekt, Vergleich, Übernahme
- Kapazitätsansicht: Ressourcenbedarf je Gewerk über die Zeit (Histogramm)
- Dashboard pro Projekt und Multiprojekt-Übersicht (Ampel, Prognose Fertigstellung, gefährdete Meilensteine)

### Phase 4 – Standards, Integrationen, Historie
- Projektstandards / Vorlagen und Gewerkesequenzen mit zentraler Änderung
- Import aus MS Project (XML), Primavera P6 (XER/XML), Asta Powerproject (soweit Format zugänglich)
- Export nach MS Project XML, P6 XML
- Offene REST-API und Power-BI-Anbindung (z. B. OData-Endpunkt oder Read-Replica)
- Vollständiges Audit-Log: Wer hat wann was geändert, Zeitreise-Ansicht auf frühere Planstände
- Abnahme durch Bauherrn (Freigabe-Workflow mit Protokoll)

### Phase 5 – Optional / später
- BIM-Integration (IFC, 4D-Verknüpfung von Bauteilen mit Vorgängen)
- Lean Construction: Taktplanung, Wochenplanung, Last Planner, PPC-Kennzahl
- KI-Funktionen: intelligenter Import (Struktur erkennen, Gewerke zuordnen), Hinweise auf Planungsfehler, Verzögerungsprognosen

Neue Features immer einer Phase zuordnen. MVP nicht mit späteren Phasen überladen.

## Technischer Stack (festgelegt, siehe `docs/adr/0001-stack-shared-hosting.md`)

Zielumgebung ist **Shared Hosting bei all-inkl (Premium)**: PHP 8.5, MariaDB, SSL, Cronjobs.
Dort laufen keine dauerhaften Prozesse (kein Node-Server, keine WebSockets) und kein PostgreSQL.

- **Produktname:** Takto, erreichbar unter `https://takto.wbre.info`. Der Webserver zeigt auf `apps/api/public/`.
- **Backend:** PHP (lokal/CI ab 8.3, Produktion 8.5), Laravel 13, Eloquent mit Migrationen.
- **Datenbank:** MariaDB. Primärschlüssel als UUID v7. Tests laufen lokal gegen SQLite, in CI gegen MariaDB.
- **Frontend Web:** TypeScript, React, Vite, TanStack Query, Zustand. Wird gebaut (lokal oder in CI) und als statische Dateien nach `apps/api/public/app/` ausgeliefert – auf dem Server läuft kein Node.
- **UI:** Takto UI Kit in `packages/ui` (Tokens + CSS-Klassen `tk-…`), framework-neutral.
- **Auth:** Sitzungs-Cookie der Laravel-`web`-Gruppe mit CSRF-Schutz (SPA und API liegen auf derselben Domain; kein Token-Dienst). Zwei Anmeldewege: Microsoft Entra ID (OIDC) und E-Mail/Passwort. Details in `docs/adr/0002-auth-and-tenancy.md`.
- **Kalender und Gewerke:** Der Arbeitskalender (Bundesland, Arbeitstage, arbeitsfreie Zeiten) gehört zum Projekt; Gewerke gehören zur Organisation.
- **Mandanten:** Ein Benutzerkonto kann mehreren Organisationen angehören (`memberships` mit Rolle, intern oder extern). Die aktive Organisation steht in der Sitzung und wird nie aus Anfrageparametern gelesen; Routen mit Mandantendaten laufen über die Middleware `RequireOrganization`. Jede Mandantentabelle hat `organization_id`.
- **Echtzeit:** Kein WebSocket. Clients fragen das Ereignisprotokoll (`schedule_events` mit fortlaufender Versionsnummer) im Abstand weniger Sekunden ab. Konflikte über Versionsnummern. Ein externer WebSocket-Dienst kann später ergänzt werden.
- **Live-Zusammenarbeit:** Der Client fragt `GET /api/schedules/{id}/live?since=<Version>` alle 5 Sekunden ab (nur bei sichtbarem Tab); die Antwort nennt Version, Änderungen und wer den Plan offen hat (`schedule_presence`, 20 Sekunden gültig). Änderungen an Vorgängen schicken die gesehene Version im Kopf `X-Takto-Base-Version` mit; hat inzwischen jemand anderes denselben Vorgang geändert, antwortet der Server mit 409 `conflict`.
- **Hintergrundarbeit:** Laravel-Scheduler und Datenbank-Queue, angestoßen per Cronjob.
- **Dateien/Fotos:** Zunächst auf dem Webspace außerhalb von `public/` (Laravel-Storage), über Flysystem später auf S3-kompatiblen Speicher umstellbar.
- **Mobile:** Installierbare Web-App (PWA): Manifest und Icons in `apps/web/public`, der Service Worker wird als `/sw.js` vom Stamm ausgeliefert und hält nur den Rahmen der App vor (Seiten immer zuerst vom Server). Daten für den Offline-Betrieb liegen in IndexedDB (`apps/web/src/lib/offline.ts`, `docs/adr/0003-offline-in-the-browser.md`); React Native bleibt eine spätere Option. Unter 760 px Breite gibt es statt der Seitenleiste eine Leiste unten (`tk-tabs` in `Shell.tsx`: Projekte, im Projekt Baustelle/Plan/Tickets, Konto), Dialoge kommen als Blatt von unten, und die Ansicht „Baustelle“ (`SiteList`) ist der Standard. Organisation wechseln, Abmelden und „Als App installieren“ stehen dort unter „Konto“.
- **Hosting:** all-inkl (Deutschland), DSGVO.

## Architekturregeln

### Terminberechnung (Scheduling Engine)
- Die Engine ist ein **eigenes, reines Modul** ohne DB- oder UI-Abhängigkeiten.
- Eingabe: Vorgänge, Abhängigkeiten, Kalender, Projektstart. Ausgabe: frühe/späte Termine, Puffer, kritischer Pfad, Fehler (z. B. Zyklen).
- Es gibt **zwei Implementierungen mit identischem Verhalten**: TypeScript in `packages/scheduling` (Web-Client und Offline) und PHP in `apps/api/app/Scheduling` (Server: Import, API, Benachrichtigungen). Der Server ist maßgeblich.
- Beide laufen gegen dieselben Golden-Test-Fixtures in `packages/scheduling/fixtures/*.json`. Eine Änderung an der Engine ändert immer beide Implementierungen und die Fixtures im selben PR.
- Zeitrechnung in **Arbeitstagen** auf Basis des Kalenders; Datumswerte als `YYYY-MM-DD` ohne Zeitzone speichern.
- Zyklen in Abhängigkeiten werden erkannt und abgelehnt, nicht stillschweigend aufgelöst.
- Gesetzliche Feiertage je Bundesland berechnet die Engine selbst (`holidayRegion` im Kalender, Fixtures in `fixtures/holidays`); arbeitsfreie Zeiten eines Projekts kommen als `nonWorkingDates` hinein.
- Ein Vertragstermin (`deadline`, in der Datenbank: Meilenstein mit `is_contractual` und eigenem Datum) verschiebt nichts. Er begrenzt die späten Termine; der Gesamtpuffer davor kann negativ werden, `deadlineOverrunDays` nennt die Verspätung. Kritisch ist, was keinen Puffer hat (≤ 0).
- Abweichungen in Arbeitstagen (Soll-Ist gegen einen Basisplan) rechnet `workingDayDifference` der Engine (PHP: `WorkCalendar::difference`), Testfälle in `fixtures/variance`.
- Sonderarbeitstage (`extraWorkingDates` im Kalender; in der Datenbank `project_closures.kind = work`) sind Arbeitstage, auch wenn sie auf ein Wochenende, einen Feiertag oder in eine Pause fallen.
- Die Planprüfung (`checkPlan` in `packages/scheduling/src/checks.ts`, PHP: `App\Scheduling\PlanChecks`) gehört zur Engine: Sie liest einen berechneten Plan und nennt Auffälligkeiten (Codes wie `deadline_missed`, `waiting_missing`, `area_overlap`), ändert aber nichts. Beide Fassungen laufen gegen `fixtures/checks/cases.json`. Im Browser reicht `lib/planCheck.ts` den Plan hinein; welche Vorgänge eine Wartezeit brauchen, entscheidet dort der Name (`needsWaiting`), die Länge nennt das Gewerk.
- Jede Änderung an der Engine braucht Unit-Tests mit festen Beispielnetzplänen (Golden Tests).

### Daten und Historie
- Änderungen an Plänen werden als Ereignisse protokolliert (`ScheduleEvent`), damit Audit-Log, Zeitreise und Soll-Ist möglich sind.
- Löschen ist soft (`deletedAt`), außer bei DSGVO-Löschanfragen.
- Jede Tabelle mit Mandantendaten hat `organizationId`; Zugriff wird zentral geprüft, nie nur im Frontend.
- Ein Gewerk kann die Wartezeit nennen, die üblicherweise auf seine Arbeit folgt (`trades.waiting_name`, `waiting_days`; Richtwerte der Standardgewerke in `App\Support\StandardTrades`). `POST /api/tasks/{id}/waiting` setzt sie hinter den Vorgang und hängt dessen Nachfolger um. Nichts davon geschieht von selbst.
- Eine Wartezeit (`tasks.is_waiting`, z. B. Trockenzeit) ist ein Vorgang ohne Gewerk: Die Engine rechnet sie wie jeden Vorgang, die Auslastung zählt sie nicht.
- Änderungen im Plan erscheinen sofort: `apps/web/src/lib/localPlan.ts` rechnet mit der TypeScript-Engine vor und schreibt das Ergebnis in den Abfrage-Cache; die Antwort des Servers ersetzt es. Neu geladen wird erst, wenn keine Änderung mehr unterwegs ist. Maßgeblich bleibt der Server.
- Rückgängig/Wiederholen läuft im Browser (`apps/web/src/lib/undo.ts`): Es nimmt nur die eigenen Änderungen zurück und schickt dafür die Gegenänderung an den Server. Dazu gehören Ändern, Verschieben, Verknüpfen sowie Anlegen und Löschen (`POST /api/schedules/{id}/tasks/bulk`, `…/tasks/delete`, `…/tasks/restore`: Gelöschtes kommt mit seinen Verknüpfungen zurück). Auch Zeilen sortieren, Ebene hinzufügen und Ebene löschen gehören dazu (`act` in `usePlan`; mehrere aufgezeichnete Schritte fasst `History.join` zu einem zusammen).
- Planungsstände (`schedule_versions`, `App\Support\PlanState`): Vor jeder Änderung hält der Server den Plan fest, höchstens alle 15 Minuten (die neuesten 100), dazu Stände mit Namen. „Plan wiederherstellen“ setzt Vorgänge und Verknüpfungen zurück; Fortschritt, Statusmeldungen, Fotos und Tickets bleiben. Ein Basisplan ist etwas anderes: Er friert Termine für den Soll-Ist-Vergleich ein.
- Planungsmodus: Eine Variante ist ein Terminplan mit `variant_of` (Kopie des gültigen Plans, `tasks.origin_task_id` zeigt auf das Original). Nur Planer legen sie an. „Live schalten“ (`POST /api/schedules/{variante}/live`) überträgt sie in den gültigen Plan; was dort schon gemeldet wurde, bleibt an seinen Vorgängen, und Dateien der Variante werden an die gültigen Vorgänge kopiert.
- Standardsequenzen (`App\Support\StandardSequences`, `POST /api/sequences/standard`): übliche Abfolgen als Vorlage, angelegt nur auf Knopfdruck und nur, was dem Namen nach fehlt; die Dauern sind Richtwerte. Der Editor (`SequenceCanvas` in `PlanExtras.tsx`, Vorschau der Lage in `lib/sequence.ts`) zeigt die Arbeitspakete als Balken auf einer Tagesachse, rechts die Gewerke zum Anklicken oder Hineinziehen; ein Paket hat dort höchstens einen Vorgänger.
- Sequenzen (`sequences`, `sequence_items`, `sequence_links`) gehören zur Organisation. Eine eingefügte Sequenz bleibt mit ihrer Vorlage verbunden: Eine Änderung der Vorlage ändert alle Platzierungen, außer fertigen Vorgängen und von Hand geänderten Feldern (`tasks.sequence_overrides`); die Antwort nennt, was ausgelassen wurde.
- Arbeitsfreie Zeiten eines Projekts (`project_closures.kind`): `pause` ist arbeitsfrei und geht in den Kalender der Engine, `work` ist ein Sonderarbeitstag, `info` wird nur gezeigt.
- Vorschläge für den nächsten Vorgang (`task_suggestions`, `App\Support\FollowUps`, `SuggestionController`, `docs/adr/0006-plan-check-and-suggestions.md`): drei Quellen, in dieser Rangfolge: eigene Einträge der Organisation, aus ihren Plänen Gelerntes (`FollowUps::learn`, nach jedem Import und auf Knopfdruck; ein Paar zählt ab zwei Vorkommen), die Liste von Takto (`StandardFollowUps`). Namen werden über `TaskNames::key` verglichen (ohne Ort, Nummer, Klammern). Angeboten wird nur in der Seitenleiste eines Vorgangs ohne Nachfolger (`NextSuggestions`), nichts geschieht von selbst, und es ist abschaltbar. In `StandardFollowUps` stehen nur allgemeine Begriffe des Bauens, nie Namen aus Kundenplänen.
- Einstellungen des Browsers (`lib/prefs.ts`, Seite `/einstellungen`): Vorschläge an/aus, welche Prüfungen „Plan prüfen“ nennt. Sie liegen in `localStorage`, nicht am Konto. Die Seite `/vorlagen` (`pages/Library.tsx`) zeigt Sequenzen und Vorschläge außerhalb des Plans; Gäste sehen sie nicht.
- Eine Statusmeldung nennt ihren Stand (`status_reports.state`: planmäßig, Verzögerung, Störung, Fertigmeldung); Verzögerung und Störung brauchen eine Ursache.
- Fertigmeldung: Meldet ein Team oder jemand ohne Bearbeitungsrecht 100 %, speichert der Server den Stand `finished`. Abgeschlossen ist der Vorgang erst, wenn danach jemand mit Bearbeitungsrecht meldet („Bestätigen“ in der Seitenleiste); „Zurückweisen“ meldet Verzögerung mit Ursache Nacharbeiten.
- Dateien an Vorgängen (`task_files`, `TaskFileController`): anhängen und entfernen darf, wer Vorgänge bearbeitet; lesen, wer den Terminplan sieht. Erlaubt sind PDF, Bilder, Word und Excel bis 15 MB, geprüft nach Inhalt; sie liegen auf dem privaten Speicher (`storage/app/private/task-files/…`) und werden nur über eine geprüfte Route ausgeliefert.
- Ein Basisplan (`baselines`) friert die berechneten Termine eines Terminplans ein und wird nie nachträglich geändert.
- **Mitglieder und Gäste** (`docs/adr/0004-members-guests-and-project-rights.md`): Mitglieder (`is_external = false`) sehen alle Projekte und handeln nach ihrer Rolle. Gäste (`is_external = true`) bekommen aus der Rolle nichts; sie brauchen einen Platz im Projekt: im Management (`project_participants`: Bearbeiter, Reporter, Betrachter; ganzes Projekt) oder in einem Team (`project_teams`: Basis, Erweitert; nur eigene Vorgänge = dem Team zugewiesen über `tasks.team_id`, sonst die seiner Gewerke). Einzelne Rechte lassen sich je Person und je Team gegen die Stufe schalten; je Team steht fest, ob es den ganzen Plan sieht (`whole_plan`). Alles andere ist für Gäste „nicht gefunden“. Planen (Projekte, Kalender, Gewerke, Basispläne, Varianten, Beteiligte) dürfen Gäste nie; Varianten sehen sie nicht.
- **Rechte prüft eine Stelle:** `App\Support\ProjectRights`, erreichbar über `rights()`, `taskFor()`, `scheduleFor()`, `readableTaskIds()` und `visibleProjects()` im Trait `ScopesToOrganization`. Neue Routen mit Projektdaten nehmen diese und fragen nie die Rolle direkt. Der Client bekommt dasselbe als `access` (`allows`, `ownsTask`, `editsPlan` in `api.ts`).
- Statusmeldungen (`status_reports`) schreibt, wer Fortschritt melden darf; lesen darf, wer den Terminplan sieht. Fotos liegen auf dem privaten Speicher (`storage/app/private/reports/…`) und werden nur über eine geprüfte Route ausgeliefert, nie über eine öffentliche Adresse.
- Tickets (`tickets`) gehören zum Projekt. Wer das Recht `tickets.manage` im ganzen Projekt hat, legt sie an und ändert sie; ein Team sieht die Tickets seiner Gewerke und setzt nur den Status.
- Benachrichtigungen (`user_notifications`, Klasse `Notifier`) entstehen auf dem Server: neue Statusmeldung, zugewiesenes oder erledigtes Ticket, neu verletzter Vertragstermin. Die E-Mail dazu geht sofort und ohne Queue raus und darf die Anfrage nie scheitern lassen; jedes Konto kann sie abschalten.
- Fortschritt meldet, wer das Recht `tasks.report` (Meilensteine: `milestones.report`) auf dem Vorgang hat (`PATCH /api/tasks/{id}/progress`).
- Projektübersicht (`ProjectOverviewController`, `pages/ProjectTiles.tsx`): Kacheln mit Kennzahlen je Projekt; das Bild liegt auf dem privaten Speicher (`project-images/…`) und kommt nur über eine geprüfte Route. Ein Team bekommt dort keine Kennzahlen.
- Beispielprojekt (`App\Support\ExampleProject`, `POST /api/projects/example`): ein Wohnhaus mit über 100 Vorgängen aus den Standardsequenzen, nur auf Knopfdruck.

### Anmeldung und Mandanten
- Ein Microsoft-Konto wird nur über Mandanten-ID + Objekt-ID (`tid`/`oid`) erkannt, **nie über die E-Mail-Adresse** einem bestehenden Konto zugeordnet.
- Zugang entsteht nur durch eine Einladung (oder `php artisan takto:create-organization` für die erste Organisation). Es gibt keine offene Registrierung.
- Einladungslinks sind einmalig, 14 Tage gültig und nur als Hash gespeichert.
- Erlaubt eine Organisation kein Passwort-Login, ist sie nur in einer per Microsoft angemeldeten Sitzung wählbar.
- Fehlermeldungen der API sind maschinenlesbare Codes (`invalid_credentials`, `last_admin`, …); die Texte stehen im Frontend unter `apps/web/src/i18n`.

### Offline-Sync (Mobile)
- Offline erfasst werden nur Fortschritt, Statusmeldungen mit Fotos und der Status von Tickets, keine Strukturänderungen am Plan. Dafür gibt es `reportProgress`, `sendReport` und `setTicketStatus` in `apps/web/src/api.ts`; wer so etwas neu baut, nimmt diese und nicht `api()` direkt.
- Gelesen wird offline der zuletzt geladene Stand: `api()` speichert gelungene Abfragen (Liste `KEPT` in `lib/offline.ts`; keine Mitgliederlisten) und liefert sie, wenn der Server nicht erreichbar ist.
- Wartendes geht in der Reihenfolge des Schreibens raus; Konflikte: letzte Meldung gewinnt, beide bleiben in der Historie. Eine Statusmeldung trägt die ID des Geräts (`status_reports.client_id`, UUID v7), damit ein zweiter Versuch nichts verdoppelt. Zeitstempel ist der des Servers.
- Die Daten auf dem Gerät gehören einem Konto: Abmelden oder ein anderes Konto löscht alles, ein Wechsel der Organisation das Gelesene (`offline.owner`, `forgetReads`).

### Import/Export
- Jeder Importer liefert ein neutrales Zwischenformat (`ImportedSchedule`) und eine Liste von Warnungen.
- MS Project: `App\Imports\MsProjectXmlImporter` liest die XML-Datei (MSPDI, in Project „Speichern unter › XML“) und legt ein neues Projekt an (`POST /api/projects/import/msproject`). XML wird ohne externe Entitäten gelesen. Die binäre `.mpp` (Project 2010 und neuer, „MPP14“) liest `App\Imports\Mpp\MppReader` (Container: `CompoundFile`), eine Übertragung des nötigen Teils von MPXJ (LGPL) nach PHP, siehe `docs/adr/0005-reading-mpp-files.md`; `MsProjectMppImporter` gibt das Gelesene in den Begriffen des XML-Formats an den XML-Importer weiter, damit für beide dieselben Regeln gelten. Ältere, kennwortgeschützte oder beschädigte Dateien lehnt der Server ab (`mpp_old_format`, `mpp_password`, `invalid_mpp_file`). Echte Kundendateien kommen nie ins Repo; die Testdatei `tests/Fixtures/msproject/plan.mpp` enthält keine Texte.
- Der Kalender der Datei wird Kalender des Projekts (`ImportController::keepCalendar`): Ausnahmen des Projektkalenders werden zu arbeitsfreien Zeiten und Sonderarbeitstagen (höchstens 300 Zeiträume, bis drei Jahre nach dem letzten Termin). Dauern und Versätze in Kalendertagen („fortlaufend“) rechnet der Importer über den Anteil der Arbeitstage an der Woche um. Vorgangskalender, Arbeitszeiten und wiederkehrende Ausnahmen werden nicht gelesen (Warnung).
- Nach dem Import bleiben die Termine der Datei stehen (`ImportController::keepFileDates`): Wo Takto früher rechnen würde, wird der Tag der Datei frühester Anfang; begonnene Vorgänge verlieren Verknüpfungen, die ihren Terminen widersprechen. Was später liegt als in der Datei, nennt die Antwort.
- Nichts wird beim Import stillschweigend verworfen: unbekannte Felder → Warnung.
- Exporte entstehen auf dem Server in `apps/api/app/Exports` (PDF mit TCPDF, XLSX mit OpenSpout) aus den Ergebnissen der Engine; dort wird nichts berechnet. Die Farben des PDF stehen in `config/takto.php` und müssen den Tokens des UI Kits entsprechen (Test).

## Projektstruktur (Ziel)

```
apps/
  api/            # Laravel-Backend; public/ ist das Stammverzeichnis des Webservers
    app/Scheduling/   # Netzplan-Engine (PHP)
    public/app/       # gebautes Web-Frontend (nicht eingecheckt)
  web/            # Web-Frontend (React, Vite)
packages/
  scheduling/     # Netzplan-Engine (TypeScript) + gemeinsame Fixtures
  ui/             # Takto UI Kit: tokens.json, tokens.css, takto.css, Komponenten-Beispiele
docs/
  adr/            # Architekturentscheidungen
```

Später nach Bedarf: `packages/domain`, `packages/importers`, `packages/exporters`, `apps/mobile`.

## Konventionen

- Code, Bezeichner und Commit-Messages auf Englisch; UI-Texte nie im Code, sondern in `apps/web/src/i18n`.
- **Sprachen** (`docs/adr/0007-help-and-languages.md`): Deutsch ist die Quelle (`i18n/de.ts`, `extras.ts`, `checks.ts`, `library.ts`, `projects.ts`, `participants.ts`, `importer.ts`, `help.ts`), Englisch und Türkisch liegen in `i18n/en/` und `i18n/tr/` mit derselben Form (`typeof …De`, dazu ein Test). Wer einen Text ergänzt, ergänzt ihn in allen drei Sprachen im selben PR. Die Sprache ist eine Wahl des Browsers (`i18n/lang.ts`, `localStorage`), ein Wechsel lädt die Seite neu; `locale` aus `lang.ts` gilt für Datum, Sortierung und Kleinschreibung. Adressen (`/projekte`, `?ansicht=…`) bleiben deutsch. E-Mails, PDF und XLSX des Servers sind weiterhin deutsch (`APP_LOCALE`).
- **Hilfe**: Artikel als reine Daten in `apps/web/src/help/{de,en,tr}.ts` (gleiche IDs in gleicher Reihenfolge, `HELP_IDS`), Suche und Zuordnung Seite → Artikel in `help/index.ts` (`searchHelp`, `topicsFor`). `HelpDrawer` (Fragezeichen in der Leiste) zeigt die Hilfe zur offenen Seite, `/hilfe` alles. `Tip` aus `components/Help.tsx` ist das „?“ neben einem Feld; seine Sätze stehen in `i18n/help.ts`. Eine neue Seite bekommt einen Eintrag in `topicsFor`, eine neue Funktion einen Artikel oder Absatz. Die Texte sind eigene; nichts aus der Hilfe von Koppla übernehmen.
- TypeScript `strict`, keine `any` ohne Begründung im Kommentar.
- Ein Release (= ein Pull Request) bündelt mehrere zusammengehörige Punkte, nicht nur einen; jede neue Funktion mit Tests.
- Architekturentscheidungen als kurze ADR in `docs/adr/` festhalten.
- Keine Geheimnisse im Repo; `.env.example` pflegen.
- Releases haben eine Versionsnummer und einen Codenamen (Hertha-BSC-Legenden und -Spieler, nicht Reese). Liste, Reihenfolge und Verlauf stehen in `docs/releases.md`; Version und Codename in `apps/web/src/release.ts` und im PR-Titel.

## Tests

- `packages/scheduling`: Unit- und Golden-Tests, hohe Abdeckung (Ziel > 90 %).
- API: Feature-Tests mit PHPUnit; lokal gegen SQLite, in CI gegen echte MariaDB.
- Web: Komponententests für Gantt-Interaktionen, E2E-Tests (Playwright) für Kernabläufe: Projekt anlegen → Vorgänge → verknüpfen → exportieren.
- Performance-Test: Plan mit 5.000 Vorgängen und 8.000 Abhängigkeiten muss in < 200 ms berechnet und flüssig gescrollt werden.

## Nicht-funktionale Anforderungen

- DSGVO-konform, Hosting in der EU, Auftragsverarbeitungsvertrag vorbereiten.
- Sicherheitsniveau so planen, dass spätere Zertifizierungen (ISO 27001, TISAX) möglich sind: Audit-Logs, Rollenmodell, Verschlüsselung at rest und in transit, Backups.
- Bedienbar für Bauleiter:innen ohne Terminplanungs-Schulung: wenige Klicks, klare Sprache, Tastaturkürzel für Power-User.
- Mobile-App mit Handschuhen/draußen bedienbar: große Touch-Ziele, hoher Kontrast.

## Arbeitsweise für Claude

- Vor neuen Features prüfen, zu welcher Phase sie gehören, und die Phase im PR nennen.
- Fachlogik (Terminberechnung, Puffer, Kalender) immer in der Engine (`packages/scheduling` und `apps/api/app/Scheduling`), nie in UI-Komponenten oder Controllern.
- Der Plan hat drei Ansichten: „Bereiche“ (Standard: die Planfläche `apps/web/src/pages/Board.tsx`; je Sammelvorgang eine Zeile, die Vorgänge darin als Karten auf der Zeitachse, Aufteilung in `apps/web/src/lib/areaPlan.ts`), „Gantt“ und „Tabelle“; gewechselt wird unter „Mehr“. Meilensteine stehen als Flaggen auf der Kopflinie ihres Bereichs, solche ohne Bereich in der Zeile „Projekt“ ganz oben.
- Bedienung der Planfläche: Klick wählt aus und öffnet die Seitenleiste (`BoardPanel.tsx`: ansehen, mit Stift oder E bearbeiten, „Speichern“/„Verwerfen“; neu mit „Hinzufügen“). Doppelklick auf eine freie Stelle legt an, Rechtsklick öffnet das Menü für Zeile, Karte oder freie Stelle (`BoardParts.tsx`). Ziehen auf freier Fläche zieht einen Auswahlrahmen auf; Ausschnitt verschieben mit Leertaste oder mittlerer Maustaste. Die Punkte an Anfang und Ende einer Karte verknüpfen (linke oder rechte Hälfte des Ziels bestimmt die Art). Kürzel stehen in `t.board.shortcutList` und unter „Mehr › Tastaturkürzel“; neue Kürzel dort eintragen.
- Die Seitenleiste eines Eintrags hat die Reiter „Allgemein“ (Kasten „Aktueller Stand“ mit „Neuen Stand melden“, darunter Arbeitsschritte und Tickets) „Abhängigkeiten“ (je Verknüpfung eine Karte mit Mindestabstand, Puffer und Art) und „Dateien“. Zeilen lassen sich am Namen ziehen (`rowDropTarget` in `lib/taskTree.ts`). Der gemeldete Stand eines Vorgangs (`lib/stand.ts`: kein Stand, planmäßig, Verzögerung, Störung, Fertigmeldung, abgeschlossen) färbt die Karten in der Ansicht „Status“ und steht in der Legende.
- Wird ein Vorgang gelöscht, geht eine Wartezeit mit, die nur auf ihn folgt (`withTheirWaits`).
- Mit dem Finger verschiebt man keine Karte (ein Fingerzug scrollt, ein Tipp wählt aus); der Griff am Ende und die Punkte zum Verknüpfen gehen auch mit dem Finger.
- Das Gantt wird wie die Planfläche bedient: Klick öffnet dieselbe Seitenleiste (`EntryPanel`), Doppelklick auf eine freie Stelle legt an, Rechtsklick öffnet dasselbe Menü. Eigene Dialoge für Vorgänge gibt es dort nicht mehr.
- Gantt und Tabelle zeigen Sammelvorgänge in denselben blaugrauen Ebenenfarben wie die Planfläche (`tk-plan__row--level-n`, `tk-table__level--n`).
- Die Navigation ist auf allen Seiten die schmale dunkle Symbolleiste (`tk-shell--rail`; außerhalb des Plans zusätzlich `tk-shell--page`). Auf der Planseite (`/projekte/…`) entfällt die Kopfzeile; die Seitenleiste des Plans schwebt als eigene Karte neben der Planfläche. Ebenen sind blaugrau abgestuft, Karten satt in der Gewerkfarbe gefüllt.
- **Löschen ist nie ein Knopf.** Es steht als Text (`tk-textbtn--danger`) neben „Schließen“ oder „Speichern“ oder als roter Menüeintrag. Rückfragen stellt `components/Confirm.tsx`: „Abbrechen“ ist dort der Hauptknopf. Kein `window.confirm` und kein `window.prompt`: `useAsk()` aus `components/Ask.tsx` stellt Rückfragen und fragt Namen ab. Formulare, die nicht sofort speichern, haben „Speichern“ (oder „Hinzufügen“) und „Verwerfen“.
- „Plan prüfen“ steht unter „Mehr“ (`PlanCheckDialog` in `pages/PlanCheck.tsx`, eingebunden in `ProjectPage`); ein Klick auf einen Eintrag wählt ihn in Planfläche oder Gantt aus (`showTask`).
- Alles, was nicht ständig gebraucht wird (Ansichten, Terminpläne, Export, Kalender, Freigaben, Projekt), steht unter „Mehr“ – keine Knopfreihen über dem Plan.
- Gemeinsame Teile (Laden und Ändern eines Plans, Ziehen) stehen in `apps/web/src/pages/PlanShared.tsx`, Planungsstände, Sequenzen und Varianten in `PlanExtras.tsx`. Taktplanung im engeren Sinn bleibt Phase 5.
- Oberflächen aus dem Takto UI Kit bauen (`packages/ui`, Regeln in `packages/ui/GUIDELINES.md`); keine festen Farbwerte in Komponenten. Die Klassen der Planfläche beginnen mit `tk-pb` (`tk-board` gehört dem Ticket-Board).
- Bei Unklarheit über Fachbegriffe das Glossar oben verwenden oder nachfragen, nicht raten.
- Nach Änderungen Tests ausführen und Ergebnis nennen.
- Diese Datei aktualisieren, wenn sich Stack, Struktur oder Regeln ändern.
