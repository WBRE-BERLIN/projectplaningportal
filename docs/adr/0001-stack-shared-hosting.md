# ADR 0001: Stack für Shared Hosting (all-inkl)

Status: angenommen · 2026-12-17

## Kontext

Takto wird auf einem all-inkl-Premium-Paket betrieben: PHP 8.5, MariaDB, SSL, Cronjobs.
Der ursprüngliche Vorschlag (Node.js-Backend, PostgreSQL, WebSockets, S3) setzt einen
eigenen Server voraus. Auf Shared Hosting gibt es keine dauerhaft laufenden Prozesse.

Die Subdomain `takto.wbre.info` zeigt auf `…/takto.wbre.info/public/`.

## Entscheidung

1. **Backend in PHP mit Laravel 13, Datenbank MariaDB.** Das Stammverzeichnis des
   Webservers ist `apps/api/public/`; alles andere liegt außerhalb des Web-Zugriffs.
2. **Frontend als React-SPA (Vite), statisch ausgeliefert** aus `apps/api/public/app/`.
   Gebaut wird lokal oder in CI, nie auf dem Server.
3. **Zwei Engine-Implementierungen** (TypeScript für Client/Offline, PHP für den Server)
   mit gemeinsamen Golden-Test-Fixtures als JSON. Der Server ist maßgeblich.
4. **Echtzeit über Abfragen des Ereignisprotokolls** (Polling mit Versionsnummer) statt WebSockets.
5. **Anmeldung** über Microsoft Entra ID (OIDC) und E-Mail/Passwort, Sitzung per Cookie.
6. **Mandantenfähigkeit** über `organization_id` an jeder Mandantentabelle; ein Konto kann
   über `memberships` mehreren Organisationen angehören (intern oder extern, mit Rolle).
7. **Hintergrundarbeit** über Laravel-Scheduler und Datenbank-Queue per Cronjob.
8. **Dateien** zunächst im Laravel-Storage auf dem Webspace, später S3-kompatibel.
9. **Mobile zuerst als PWA**, React Native bleibt offen.

## Folgen

- Die Engine muss doppelt gepflegt werden. Die gemeinsamen Fixtures sind die Absicherung;
  ohne sie darf keine Engine-Änderung gemergt werden.
- Live-Zusammenarbeit hat eine Verzögerung von wenigen Sekunden und erzeugt Grundlast durch
  Abfragen. Wenn das nicht reicht: externer WebSocket-Dienst oder Umzug auf einen eigenen Server.
- Das Performance-Ziel (5.000 Vorgänge in < 200 ms) gilt für die TypeScript-Engine im Browser;
  für die PHP-Engine wird es gemessen und hier nachgetragen.
- PostgreSQL-Funktionen stehen nicht zur Verfügung; nur portables SQL über Eloquent verwenden.
- Ein späterer Umzug auf einen eigenen Server bleibt möglich: Laravel und MariaDB laufen dort unverändert.

## Microsoft-Anmeldung

In Entra ID eine App-Registrierung anlegen:

- Umleitungs-URI (Web): `https://takto.wbre.info/auth/microsoft/callback`
- Kontotypen: „Konten in einem beliebigen Organisationsverzeichnis“, wenn sich auch Externe
  mit ihrem Firmenkonto anmelden sollen; sonst nur der eigene Mandant.
- Werte `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `MICROSOFT_TENANT_ID` in die `.env`
  auf dem Server eintragen, nie ins Repository.

Voraussetzung: SSL für die Subdomain ist aktiviert (Let's Encrypt im KAS).
