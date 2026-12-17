Takto ist eine kollaborative Web- und Mobile-Software für Bauterminpläne: planen, Fortschritt von der Baustelle erfassen, Risiken früh sehen. Sie wird von Terminplaner:innen genauso benutzt wie von Bauleiter:innen und Gewerken ohne Schulung – jede Ansicht muss ohne Erklärung lesbar sein.

## Sprache

- UI-Texte auf Deutsch, Sie-Form im Web („Starten Sie aus einem Projektstandard“), Du/Ihr in der Mobile-App für die Baustelle („Wie weit seid ihr?“).
- Verwende die Fachbegriffe aus dem Glossar und keine anderen: Projekt, Terminplan, Vorgang, Sammelvorgang, Meilenstein, Abhängigkeit, Gewerk, Gewerkesequenz, Projektstandard, Puffer, Kritischer Pfad, Statusmeldung, Ticket, Basisplan, Kalender.
- Buttons beginnen mit dem Objekt oder Verb der Handlung: „Vorgang anlegen“, „Basisplan speichern“, „Einladung senden“. Kein „OK“, kein „Absenden“.
- Dauer und Abweichung immer in Arbeitstagen mit Einheit: „5 AT“, „+2 AT“, „−3 AT“. Abhängigkeitstypen als EA, AA, EE, AE.
- Datum in der UI `TT.MM.JJJJ`, gespeichert als `YYYY-MM-DD`. Zahlen, Daten und Puffer im Stil `mono`, damit Ziffern untereinander stehen.
- Keine Emojis, keine Ausrufezeichen. Ein Satz erklärt die Wirkung: „‚Elektro Rohinstallation‘ beginnt 1 Arbeitstag nach dem Anfang von ‚Decke über EG‘.“

## Farbe

- Grund ist `bg`, Inhalte liegen auf `surface`; `surface-sunken` für Tabellenköpfe und arbeitsfreie Tage. Text in `ink`, Nebensächliches in `ink-muted`.
- `brand` (Petrol) gehört der Primäraktion, der aktiven Navigation und Links. Höchstens ein `tk-btn--primary` pro Ansicht. Text darauf ist `on-brand`, nie fest Weiß.
- `accent` (Signalorange) ist für das reserviert, was im Plan ins Auge springen muss: Heute-Linie, Meilenstein-Raute, Auswahlrahmen, Auslöser einer Wirkkette. Nicht für Buttons.
- Status hat feste Bedeutung: `ok` = im Plan, `danger` = verzögert/Fehler, `warn` = gefährdet/Warnung, `info` = voraus/Hinweis. **Jeder Status trägt ein Icon und ein Wort** – Rot und Grün allein sind für viele nicht unterscheidbar.
- `critical` (Alias von `danger`) markiert den kritischen Pfad als Rahmen, nie als Füllung – die Füllung des Balkens bleibt die Gewerk-Farbe.
- `trade-1` … `trade-8` sind Gewerk-Farben. Ein Gewerk hat überall dieselbe Farbe: Chip, Balken, Streifen in der Liste, Säule im Histogramm. Text darauf ist `on-trade`.
- Beide Themes (`light`, `dark`) sind vollständig; setze `data-theme` am `<html>`. Keine festen Hex-Werte in Komponenten.

## Typografie

- Eine Familie für Text (`sans`, IBM Plex Sans) und eine für Ziffern (`mono`, IBM Plex Mono), beide von Google Fonts.
- `title` für den Seitentitel, `heading` für Karten und Dialoge, `subheading` innerhalb von Karten, `body` für alles andere im Web.
- In der Mobile-App ist `body-lg` der Standard. `overline` (Versalien) nur für Spaltenköpfe und Gruppenlabels.

## Form und Raum

- Abstände nur aus `space-1` … `space-7`. Karten haben `space-4` Innenabstand, zwischen Karten `space-4` bis `space-5`.
- Radien: `radius-sm` für Balken und Badges, `radius-md` für Buttons und Felder, `radius-lg` für Karten und Dialoge, `radius-pill` für Avatare, Schalter und Gewerk-Chips.
- Trennung durch Linien (`line`), nicht durch Schatten. `shadow-sm` nur für Karten auf `bg`, `shadow-md` nur für Schwebendes (Menü, Dialog, Toast).
- Rahmen von Bedienelementen sind `line-strong`, damit sie auch draußen erkennbar sind.
- Fokus ist immer sichtbar: 2px `focus`, 2px Abstand.
- Web: Bedienelemente `control-h` (36px). Mobile: `control-h-lg` (52px), mit Handschuhen bedienbar, eine Aufgabe pro Bildschirm, Hauptaktion unten über die volle Breite.
- Gantt: eine Zeile ist `row-h` hoch, ein Tag `day-w` breit.
- Keine Bewegung außer Zustandswechseln; unter „Bewegung reduzieren“ entfällt auch die.

## Icons

- Strich-Icons auf 24er-Raster, Strichstärke 1.75, runde Enden, Farbe über `currentColor` (Klasse `tk-icon`, 16px; `tk-icon--lg` 24px). Die Pfade stehen inline in den Vorschauen der Komponenten.
- Icons begleiten Text, sie ersetzen ihn nicht. Reine Icon-Buttons brauchen ein `aria-label`.
- Das Logo ist die Wortmarke „Takto“ mit drei versetzten Balken (Komponente Logo).

## Komponenten verwenden

- Die Komponenten sind reine CSS-Klassen mit Präfix `tk-` in `components/bundle.css` – ohne JavaScript-Framework, verwendbar in PHP-Templates genauso wie in React. Lade erst die Tokens, dann `bundle.css`.
- Fachlogik gehört nie in die Oberfläche: Termine, Puffer, kritischer Pfad und Feiertage liefert die Scheduling-Engine; die Komponenten stellen nur dar.
- Mandantenfähigkeit zeigt sich in drei Komponenten: OrgSwitcher (Organisation wechseln), InviteDialog (Interne und Externe einladen) und MembersTable (Rollen, Anmeldeweg, offene Einladungen). Externe sind immer mit dem Badge „extern“ gekennzeichnet.
- Anmeldung (Login) bietet Microsoft und E-Mail/Passwort; das Microsoft-Zeichen bleibt unverändert und erscheint nur im Anmelde-Button.
- Rollen heißen Admin, Planer, Bearbeiter, Leser, Gewerk.
