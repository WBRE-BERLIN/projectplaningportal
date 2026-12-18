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

## Namensliste

Vergeben: Sobek (Hanne Sobek), Beer (Erich „Ete“ Beer), Preetz (Michael Preetz), Marcelinho, Friedrich (Arne Friedrich), Dárdai (Pál Dárdai).

Als Nächstes, in dieser Reihenfolge:

1. Király (Gábor Király)
2. Zecke (Andreas „Zecke“ Neuendorf)
3. Kruse (Axel Kruse)
4. van Burik (Dick van Burik)
5. Šimunić (Josip Šimunić)
6. Pantelić (Marko Pantelić)
7. Kovač (Niko Kovač)
8. Deisler (Sebastian Deisler)
9. Rekdal (Kjetil Rekdal)
10. Sverrisson (Eyjólfur Sverrisson)
11. Horr (Lorenz Horr)
12. Kliemann (Uwe Kliemann)
13. Sidka (Wolfgang Sidka)
14. Granitza (Karl-Heinz Granitza)
15. Brück (Holger Brück)
16. Nigbur (Norbert Nigbur)

Ist die Liste aufgebraucht, wird sie mit weiteren Hertha-Spielern verlängert.
