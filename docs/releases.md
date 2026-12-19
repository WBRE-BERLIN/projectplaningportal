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
| 0.9 | Kruse | Ansicht „Bereiche“ ausgebaut: Abhängigkeitspfeile auch über Zeilen hinweg, Bereiche zum Zuklappen mit Balken über die ganze Dauer, Vertragstermine mit Schloss und Datum, Färbung nach Gewerk, Status oder Soll-Ist, Wartezeiten (z. B. Trockenzeit) als schraffierte Karten, Verknüpfen durch Ziehen, Rückgängig/Wiederholen, Auslastung je Kalenderwoche |
| 0.10 | van Burik | Flüssige Bedienung in „Bereiche“ und „Gantt“: Änderungen erscheinen sofort (die Engine rechnet im Browser vor, der Server bestätigt), mehrere Züge hintereinander ohne Warten, Markierung an der Stelle, an der ein Doppelklick anlegt, sichtbare Anfasser für Dauer und Verknüpfung, Einträge bleiben beim Verschieben auf ihrer Linie |
| 0.11 | Šimunić | Standardgewerke eines Hochbaus per Knopf, mit Richtwerten für Trocken- und Aushärtezeiten je Gewerk; am Vorgang schlägt Takto die Wartezeit seines Gewerks vor und setzt sie zwischen den Vorgang und seine Nachfolger |
| 0.12 | Pantelić | Ansicht „Bereiche“: Meilensteine auf der Kopflinie ihres Bereichs, Zeile „Ereignisse“ für Meilensteine ohne Bereich, abgesetzte Kopfzeilen je Ebene, Kalenderwochen auch im Tagesmaßstab, Sprung von der Warnung zum verletzten Vertragstermin im Plan |
| 1.0 | Kovač | Neue Planfläche nach dem Vorbild von Koppla: schlanke Leiste mit „Filter“, stufenlosem Maßstab und „Mehr“, Zeilen je Ebene, Karten mit mehr Angaben, Meilensteine als Flaggen; Seitenleiste zum Ansehen, Bearbeiten und Anlegen; Kontextmenüs, Tastaturkürzel, Auswahlrahmen und Mehrfachauswahl; Verknüpfen von Anfang oder Ende, Abhängigkeit per Klick ändern oder entfernen; Rückgängig auch für Anlegen und Löschen; Planungsstände („Plan wiederherstellen“), Planungsmodus mit Varianten, Sequenzen, Projektpause und Infozeitraum, Meldung „Planmäßig / Verzögerung / Störung“; Löschen nie mehr als Knopf |
| 1.1 | Deisler | Fertigmeldung: Meldet ein Unternehmen seine Arbeit fertig, prüft die Planung und bestätigt oder weist zurück. Reiter „Dateien“ am Vorgang (PDF, Bilder, Word, Excel). Zeilen am Namen ziehen und sortieren; Sortieren, Ebene hinzufügen und Ebene löschen lassen sich zurücknehmen. Eigene Dialoge statt der Abfragen des Browsers (Namen, Rückfragen). |
| 1.2 | Rekdal | Offline-Betrieb: Der zuletzt geladene Stand bleibt ohne Netz lesbar; Fortschritt, Statusmeldungen mit Fotos und Ticket-Status warten auf dem Gerät und werden nachgesendet. Handy-Oberfläche: Leiste unten, Baustellenliste mit Reitern und Suche, Dialoge als Blatt von unten, Projektliste als Karten. „Als App installieren“ im Konto. Dateien einer Variante gehen beim Live-Schalten mit. Gantt und Tabelle mit den Ebenenfarben der Planfläche. Die dunkle Symbolleiste gilt auf allen Seiten. Das Gantt wird wie die Planfläche bedient (Seitenleiste, Menü, Anlegen per Doppelklick). Sequenz-Editor mit Zeitachse und Gewerkeliste; Standardsequenzen (Rohbau Regelgeschoss, Steildach, Fassade, Innenausbau Wohnung, Bad, Estrich und Bodenbelag) auf Knopfdruck. |
| 1.3 | Sverrisson | Mitglieder und Gäste: Gäste bekommen ihren Platz je Projekt, im Management (Bearbeiter, Reporter, Betrachter) oder in einem Team (Firma mit Gewerken, Basis oder Erweitert), mit Einzelschaltern je Recht und der Wahl, ob ein Team den ganzen Plan oder nur seine Vorgänge sieht; Vorgänge lassen sich einer Firma direkt zuweisen. Projektübersicht als Kacheln mit Bild, Fortschritt, Fertigstellung, Verzögerungen und nächstem Meilenstein. Import aus MS Project (XML). Beispielprojekt mit über 100 Vorgängen auf Knopfdruck. Messung mit 1200 Vorgängen in einem Plan. |
| 1.4 | Horr | Import von `.mpp`-Dateien (Project 2010 und neuer) mit eigenem Leser in PHP, geprüft gegen MPXJ. Die Termine der Datei bleiben stehen: Wo Takto früher rechnen würde, wird der Termin der Datei frühester Anfang; begonnene Vorgänge behalten ihre Termine. Uploads bis 96 MB. |
| 1.5 | Kliemann | Der Kalender einer `.mpp`- oder XML-Datei wird Kalender des Projekts (arbeitsfreie Zeiten und Sonderarbeitstage); Dauern in Kalendertagen werden umgerechnet. Sonderarbeitstage im Projektkalender. „Plan prüfen“: Vertragstermine in Gefahr, Überfälliges, fehlende Wartezeiten, Arbeit während einer Wartezeit, Gewerke gleichzeitig im selben Bereich, offene Enden. Vorschläge für den nächsten Vorgang (Liste von Takto, aus den eigenen Plänen gelernt, eigene Einträge), abschaltbar. Seite „Vorlagen“ für Sequenzen und Vorschläge außerhalb des Plans, Seite „Einstellungen“. |
| 1.6 | Sidka | Hilfe: Seite „Hilfe“ mit Suche und 23 Anleitungen, Hilfe zur jeweiligen Seite über das Fragezeichen in der Leiste, „?“-Tipps an Feldern, die eine Erklärung brauchen. Sprachen: Deutsch, Englisch und Türkisch, wählbar unter „Einstellungen“ und auf der Anmeldeseite. |

## Namensliste

Vergeben: Sobek (Hanne Sobek), Beer (Erich „Ete“ Beer), Preetz (Michael Preetz), Marcelinho, Friedrich (Arne Friedrich), Dárdai (Pál Dárdai), Király (Gábor Király), Zecke (Andreas „Zecke“ Neuendorf), Kruse (Axel Kruse), van Burik (Dick van Burik), Šimunić (Josip Šimunić), Pantelić (Marko Pantelić), Kovač (Niko Kovač), Deisler (Sebastian Deisler), Rekdal (Kjetil Rekdal), Sverrisson (Eyjólfur Sverrisson), Horr (Lorenz Horr), Kliemann (Uwe Kliemann), Sidka (Wolfgang Sidka).

Als Nächstes, in dieser Reihenfolge:

7. Granitza (Karl-Heinz Granitza)
8. Brück (Holger Brück)
9. Nigbur (Norbert Nigbur)

Ist die Liste aufgebraucht, wird sie mit weiteren Hertha-Spielern verlängert.
