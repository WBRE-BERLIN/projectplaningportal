# ADR 0003: Offline-Betrieb im Browser

Stand: Release 1.2 „Rekdal“

## Ausgangslage

Auf der Baustelle gibt es oft kein Netz. Takto läuft auf Shared Hosting ohne dauerhafte Prozesse
(ADR 0001); eine eigene App für iOS und Android gibt es nicht.

## Entscheidung

Der Offline-Betrieb liegt vollständig in der installierbaren Web-App.

- **Rahmen:** Der Service Worker (`apps/web/public/sw.js`) hält Seite, Skript, Stile und Icons vor.
  Daten hält er nicht.
- **Lesen:** `apps/web/src/lib/offline.ts` speichert die Antwort jeder gelungenen Abfrage von
  Sitzung, Projekten, Terminplänen (mit Statusmeldungen, Tickets, Dateilisten), Gewerken und
  Benachrichtigungen in IndexedDB. Erreicht eine Abfrage den Server nicht, liefert `api()` den
  zuletzt geladenen Stand. Mitgliederlisten und Einladungen werden nicht gespeichert.
- **Schreiben:** Nur was die Baustelle meldet, wartet auf dem Gerät: Fortschritt, Statusmeldungen
  mit Fotos und der Status eines Tickets (`reportProgress`, `sendReport`, `setTicketStatus` in
  `api.ts`). Alles andere – der Plan selbst – geht nur mit Netz.
- **Senden:** Wartendes geht in der Reihenfolge des Schreibens raus, sobald der Server wieder
  antwortet. Die letzte Meldung gilt (kein `X-Takto-Base-Version`). Eine Statusmeldung trägt die
  ID des Geräts (`status_reports.client_id`, UUID v7); kommt sie zweimal an, speichert der Server
  sie einmal. Lehnt der Server ab (Vorgang gelöscht, Recht entzogen), wird die Meldung verworfen
  und das dem Benutzer gesagt; bei einem Serverfehler oder abgelaufener Sitzung bleibt sie liegen.
- **Schutz:** Die Daten auf dem Gerät gehören einem Konto. Meldet sich ein anderes Konto an oder
  meldet sich jemand ab, wird alles gelöscht; ein Wechsel der Organisation löscht das Gelesene.

## Folgen

- Zeitstempel einer nachgesendeten Meldung ist der Eingang beim Server, nicht der Moment des
  Schreibens.
- Fotos früherer Meldungen sind offline nicht zu sehen.
- Die Daten liegen unverschlüsselt im Speicher des Browsers; Schutz ist die Gerätesperre.
