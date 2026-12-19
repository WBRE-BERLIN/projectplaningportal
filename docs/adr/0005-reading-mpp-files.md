# ADR 0005: `.mpp`-Dateien selbst lesen

Stand: Release 1.4 „Horr“ (Phase 4, Import)

## Ausgangslage

Terminpläne kommen in der Praxis als `.mpp` an, nicht als XML. Das Format ist nicht veröffentlicht.
Auf dem Shared Hosting läuft kein Java (MPXJ) und kein fremdes Programm; ein Online-Umwandler
würde Projektdaten an Dritte geben.

## Entscheidung

Takto liest `.mpp` selbst, in PHP und ohne Abhängigkeiten:

- `App\Imports\Mpp\CompoundFile` liest den Container (Compound File Binary, wie alte Office-Dateien).
- `App\Imports\Mpp\MppReader` liest daraus Vorgänge und Verknüpfungen im Format „MPP14“
  (Project 2010 und neuer). Der Aufbau folgt dem, was die Open-Source-Bibliothek MPXJ (LGPL,
  mpxj.org) herausgefunden hat; die Klasse ist eine Übertragung des dafür nötigen Teils.
- `App\Imports\MsProjectMppImporter` übergibt das Gelesene in den Begriffen des XML-Formats an
  `MsProjectXmlImporter`. So gelten für beide Formate dieselben Regeln und Warnungen.

Gelesen werden: Vorgänge, Gliederung, Dauer mit Einheit, Anfang, Fortschritt, Meilenstein,
manuell/automatisch, aktiv, Einschränkung, Stichtag, Verknüpfungen mit Art und Versatz.
Nicht gelesen werden Kalender, Ressourcen, Basispläne, Notiztexte und eigene Felder; das sagt
die Warnung `mpp_not_read` bei jedem Import.

## Geprüft gegen

22 echte Pläne (13 bis 6.001 Vorgänge, bis 75 MB). 21 liest MPXJ; der Leser stimmt dort in allen
verglichenen Feldern für alle 29.495 Vorgänge und 22.851 Verknüpfungen überein. Eine Datei
ist beschädigt und wird von beiden abgelehnt. Die echten Dateien liegen nicht im Repo. Die
Testdatei `tests/Fixtures/msproject/plan.mpp` ist aus einem der Pläne gebaut: nur die nötigen
Datenströme, alle Texte entfernt, Namen durch „Vorgang <Nummer>“ ersetzt; die erwarteten Werte
daneben stammen aus MPXJ.

## Grenzen

- Project 2007 und älter (MPP8/9/12): abgelehnt mit `mpp_old_format`, Weg über XML.
- Kennwortgeschützte Dateien: abgelehnt mit `mpp_password`.
- Eine beschädigte Datei endet immer in `InvalidImportFile`: alle Offsets werden geprüft, Ketten
  sind begrenzt (Test mit zufällig veränderten Dateien).
- Dateien sind oft 10 bis 15 MB groß, einzelne über 70 MB. `public/.user.ini` hebt das Upload-Limit von PHP auf 96 MB,
  der Import bittet um mehr Speicher und Zeit (ein Plan mit 6.000 Vorgängen braucht lokal rund 17 Sekunden);
  ob der Hoster das übernimmt, zeigt sich erst auf dem Server.

## Lizenz

Der Leser ist von MPXJ abgeleitet (LGPL). Solange Takto nur als Dienst betrieben wird, entsteht
daraus keine Pflicht. Wird Takto als Software weitergegeben, muss der Ordner `app/Imports/Mpp`
unter der LGPL mitgegeben werden; das sollte dann jemand rechtlich prüfen.

## Termine nach dem Import

Takto rechnet jeden Plan neu. Was MS Project anders hält (manuell geplante Vorgänge,
Verknüpfungen an Sammelvorgängen, Kalender-Ausnahmen, Ist-Termine), würde Termine verschieben.
Deshalb gilt für beide Formate: Liegt ein Eintrag nach Taktos Rechnung früher als in der Datei,
wird der Tag der Datei sein frühester Anfang (`dates_kept`). Hat die Arbeit begonnen und läge
der Eintrag später, verliert er die eingehenden Verknüpfungen (`links_of_begun_work`). Was sonst
später liegt, bleibt so und wird gezählt (`dates_later`): Dort verlangen es die Verknüpfungen.

Solange die Kalender der `.mpp` nicht gelesen werden, rechnet Takto mit Montag bis Freitag. Pläne mit
Samstagsarbeit oder eigenen Vorgangskalendern liegen deshalb in Teilen später als in der Datei (in den
Proben bis zu einem Drittel der Vorgänge). Die Kalender zu lesen ist der nächste Schritt.
