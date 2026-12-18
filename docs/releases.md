# Releases

Jedes Release bekommt eine Versionsnummer und einen Codenamen. Die Codenamen sind Legenden und Spieler
von Hertha BSC, in der Reihenfolge der Liste unten. Fabian Reese ist ausdrücklich ausgenommen.

Regeln:

- Ein Release bündelt mehrere zusammengehörige Punkte (nicht nur einen) zu einem Funktionsschritt, der nach `main`
  gemergt und damit ausgerollt wird.
  Reine Korrekturen danach bekommen keinen neuen Codenamen, sondern eine dritte Stelle (z. B. `0.2.1`).
- Der Pull Request eines Releases nennt Version und Codename im Titel: `Release 0.2 „Beer“: …`.
- Version und Codename stehen in `apps/web/src/release.ts` und werden in der Seitenleiste angezeigt.
- Beim Release wird die Tabelle „Verlauf“ ergänzt und der nächste freie Name aus der Liste genommen.

## Verlauf

| Version | Codename | Inhalt |
|---|---|---|
| 0.1 | Sobek | Anmeldung (Microsoft und Passwort), Organisationen, Rollen, Einladungen, Deployment auf all-inkl |
| 0.2 | Beer | Projekte, Terminpläne, Vorgänge mit Sammelvorgängen und Meilensteinen, Änderungsprotokoll |
| 0.3 | Preetz | Terminberechnung: Abhängigkeiten (EA, AA, EE, AE mit Versatz), Endtermine, Puffer, kritischer Pfad |
| 0.4 | Marcelinho | Arbeitskalender (Feiertage je Bundesland, Arbeitstage, arbeitsfreie Zeiten), Gewerke mit Farben, Gantt-Ansicht mit Verschieben, Dauer ziehen und Verknüpfen |
| 0.5 | Friedrich | Export als PDF (Gantt, A3/A4) und Excel, Vertragstermine mit Warnung und negativem Puffer, Filter nach Gewerk, Bezeichnung und kritischem Pfad, „Passwort vergessen“ – schließt Phase 1 ab |
| 0.6 | Dárdai | Basispläne mit Soll-Ist-Vergleich, Fortschritt je Vorgang (in Sammelvorgängen nach Dauer gewichtet), Freigabe von Projekten für Externe; Gewerke melden Fortschritt für ihre Vorgänge – Beginn von Phase 2 |
| 0.7 | Király | Bereichsansicht als Standard (eine Zeile je Bauabschnitt oder Geschoss, Vorgänge nebeneinander, Farbe nach Gewerk), überarbeitetes Gantt (Liste mit Spalten, Bearbeiten-Dialog, Ausschnitt ziehen, „Heute“), Statusmeldungen mit Fotos und Störungsgrund, Tickets für Gewerke, Benachrichtigungen in der App und per E-Mail |
| 0.8 | Zecke | Live-Zusammenarbeit (Änderungen anderer erscheinen von selbst, Anzeige wer im Plan ist, Schutz vor gegenseitigem Überschreiben), Oberfläche auf Handybreite mit der Ansicht „Baustelle“, Takto als installierbare App, Projekt duplizieren |

## Namensliste

Vergeben: Sobek (Hanne Sobek), Beer (Erich „Ete“ Beer), Preetz (Michael Preetz), Marcelinho, Friedrich (Arne Friedrich), Dárdai (Pál Dárdai), Király (Gábor Király), Zecke (Andreas „Zecke“ Neuendorf).

Als Nächstes, in dieser Reihenfolge:

1. Kruse (Axel Kruse)
2. van Burik (Dick van Burik)
3. Šimunić (Josip Šimunić)
4. Pantelić (Marko Pantelić)
5. Kovač (Niko Kovač)
6. Deisler (Sebastian Deisler)
7. Rekdal (Kjetil Rekdal)
8. Sverrisson (Eyjólfur Sverrisson)
9. Horr (Lorenz Horr)
10. Kliemann (Uwe Kliemann)
11. Sidka (Wolfgang Sidka)
12. Granitza (Karl-Heinz Granitza)
13. Brück (Holger Brück)
14. Nigbur (Norbert Nigbur)

Ist die Liste aufgebraucht, wird sie mit weiteren Hertha-Spielern verlängert.
