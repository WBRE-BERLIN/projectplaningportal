# Deployment auf all-inkl

Die Anwendung wird vollständig in GitHub Actions gebaut (`.github/workflows/deploy.yml`), als ein
Archiv (`release.zip`) per FTPS auf den Webspace geladen und dort von `public/ops-deploy.php` entpackt.
Einzeln übertragen sind die rund 7.500 Dateien zu langsam und brechen ab. Beim Entpacken werden die
Code-Ordner ersetzt; `.env` und die Daten in `storage/` bleiben erhalten. Auf dem Server wird nichts installiert und kein Befehl ausgeführt; die
Datenbank-Migrationen stößt die Pipeline über einen geschützten Aufruf (`POST /ops/migrate`) an.

Stand: läuft; erstes erfolgreiches Ausrollen am 18.12.2026.

## Einmalig im KAS (all-inkl)

1. **SSL aktivieren** für `takto.wbre.info` (Let's Encrypt). Ohne HTTPS funktionieren weder die
   Sitzungs-Cookies noch die Microsoft-Anmeldung.
2. **PHP 8.5** für die Subdomain wählen (bereits eingestellt). Das Stammverzeichnis bleibt
   `/takto.wbre.info/public/`.
3. **Datenbank anlegen** (MariaDB). Name, Benutzer und Passwort notieren; der Host ist `localhost`.
4. **Eigenen FTP-Benutzer anlegen**, dessen Verzeichnis auf `/takto.wbre.info/` beschränkt ist.
   So kann die Pipeline nichts außerhalb dieser Anwendung verändern.
5. **Postfach oder Absenderadresse** für E-Mails (Einladungen), z. B. `takto@wbre.info`.

## Einmalig in GitHub

Unter *Settings → Secrets and variables → Actions* diese **Secrets** anlegen:

| Secret | Inhalt |
|---|---|
| `FTP_SERVER` | FTP-Server des Accounts, z. B. `<login>.kasserver.com` |
| `FTP_USERNAME` | der FTP-Benutzer aus Schritt 4 |
| `FTP_PASSWORD` | dessen Passwort |
| `TAKTO_OPS_TOKEN` | derselbe Wert wie `TAKTO_OPS_TOKEN` in der `.env` auf dem Server |

Optionale **Variablen**: `DEPLOY_PATH` (Zielordner relativ zum FTP-Benutzer, Standard `./`) und
`APP_URL` (Standard `https://takto.wbre.info`).

### Die `.env` auf dem Server

Die Konfiguration liegt nur auf dem Server unter `/takto.wbre.info/.env` (eine Ebene über `public/`,
von außen nicht abrufbar) und wird dort per FTP oder im KAS-WebFTP angesehen und bearbeitet. Das
Ausrollen überschreibt sie nicht. Änderungen wirken sofort, ein neues Ausrollen ist nur nötig, wenn
`TAKTO_BOOTSTRAP_…` greifen soll. Wird `TAKTO_OPS_TOKEN` geändert, muss das gleichnamige GitHub-Secret
denselben Wert bekommen.

Inhalt:

```ini
APP_NAME=Takto
APP_ENV=production
APP_KEY=base64:…
APP_DEBUG=false
APP_URL=https://takto.wbre.info
APP_LOCALE=de
APP_FALLBACK_LOCALE=en

LOG_CHANNEL=daily
LOG_LEVEL=warning

DB_CONNECTION=mariadb
DB_HOST=localhost
DB_PORT=3306
DB_DATABASE=…
DB_USERNAME=…
DB_PASSWORD=…

SESSION_DRIVER=database
SESSION_LIFETIME=480
SESSION_SECURE_COOKIE=true
CACHE_STORE=database
QUEUE_CONNECTION=sync

MAIL_MAILER=smtp
MAIL_HOST=<login>.kasserver.com
MAIL_PORT=465
MAIL_SCHEME=smtps
MAIL_USERNAME=…
MAIL_PASSWORD=…
MAIL_FROM_ADDRESS=takto@wbre.info
MAIL_FROM_NAME=Takto

MICROSOFT_CLIENT_ID=…
MICROSOFT_CLIENT_SECRET=…
MICROSOFT_TENANT_ID=common

TAKTO_OPS_TOKEN=…
TAKTO_BOOTSTRAP_ORGANIZATION="WBRE Berlin"
TAKTO_BOOTSTRAP_ADMIN_EMAIL=…
```

Zwei Werte erzeugen Sie selbst:

```bash
echo "base64:$(openssl rand -base64 32)"
```

```bash
openssl rand -hex 32
```

Der erste ist `APP_KEY` (verschlüsselt Sitzungen; nach dem ersten Deployment nicht mehr ändern),
der zweite `TAKTO_OPS_TOKEN`. Enthält ein Wert Leerzeichen oder `#`, in doppelte Anführungszeichen setzen.

`MICROSOFT_TENANT_ID`: `common` = Firmen- und private Konten, `organizations` = nur Firmenkonten,
oder die Mandanten-ID für ausschließlich den eigenen Mandanten. Der Wert muss zu den „unterstützten
Kontotypen“ der App-Registrierung passen.

## Ausrollen

*Actions → Deploy → Run workflow* (Branch wählen). Später läuft es automatisch bei jedem Push auf `main`.
Der erste Lauf lädt alle Abhängigkeiten hoch und dauert deutlich länger als die folgenden.

## Erste Organisation

Beim ersten Ausrollen legt die Anwendung die Organisation aus `TAKTO_BOOTSTRAP_ORGANIZATION` an und
schickt eine Admin-Einladung an `TAKTO_BOOTSTRAP_ADMIN_EMAIL`. Der Link kommt nur per E-Mail und steht
nicht im Protokoll der Pipeline. Schlägt der Versand fehl, bricht das Ausrollen mit einem Fehler ab und
versucht es beim nächsten Lauf erneut – dann die `MAIL_…`-Werte prüfen. Solange noch niemand Mitglied ist, lässt sich die Adresse korrigieren: `TAKTO_BOOTSTRAP_ADMIN_EMAIL`
in der `.env` ändern und neu ausrollen – die alte Einladung wird zurückgezogen, die neue
verschickt. Sobald das erste Mitglied existiert, werden die beiden Werte ignoriert.

## Was noch fehlt

- Geplante Aufgaben: all-inkl ruft Cronjobs per URL auf; ein entsprechender Endpunkt wird ergänzt,
  sobald es die erste geplante Aufgabe gibt.
- Datensicherung der Datenbank.
- Zurückrollen auf eine frühere Version (bisher: älteren Stand erneut ausrollen).
