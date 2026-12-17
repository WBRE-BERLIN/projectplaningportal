# Gantt

Das Herzstück: Vorgangsliste links, Zeitachse rechts. Der Aufrufer liefert Zeilen (Sammelvorgang, Vorgang, Meilenstein) mit Start/Ende in Tagen ab Projektstart; ein Tag ist `day-w` breit, eine Zeile `row-h` hoch. **Alle Termine, Puffer und der kritische Pfad kommen aus `packages/scheduling` – die Komponente rechnet nichts selbst.**

- `.tk-bar` trägt die Gewerk-Farbe (`--c`), `.tk-bar__fill` den Fortschritt.
- `.tk-bar--critical` (roter Doppelrahmen) = kritischer Pfad; zusätzlich ist der Gesamtpuffer „0“ in der Liste fett – nie nur Farbe.
- `.tk-bar--baseline` = Basisplan (Soll) als dünner grauer Balken darunter.
- `.tk-bar--group` = Sammelvorgang, `.tk-ms` = Meilenstein, `.tk-ms--contract` = vertraglich bindend.
- Abhängigkeiten als rechtwinklige Pfeile im SVG `.tk-gantt__links` (kritische mit `.crit`).
- Wochenenden `surface-sunken`, Feiertage `warn-soft`, Heute-Linie `accent`.

Ab ca. 200 Zeilen virtualisieren (nur sichtbare Zeilen rendern); Ziel sind 5.000 Vorgänge.
