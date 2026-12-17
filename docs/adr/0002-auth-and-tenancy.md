# ADR 0002: Anmeldung und Mandantenfähigkeit

Status: angenommen · 2026-12-17

## Entscheidung

**Sitzung.** SPA und API liegen auf derselben Domain. Die API nutzt deshalb das Sitzungs-Cookie
der Laravel-`web`-Gruppe mit CSRF-Schutz (`XSRF-TOKEN`-Cookie → `X-XSRF-TOKEN`-Header). Kein
Sanctum, keine Tokens im Browser-Speicher.

**Zwei Anmeldewege.** E-Mail/Passwort (mindestens 12 Zeichen, fünf Fehlversuche pro Minute je
Adresse und IP) und Microsoft Entra ID über den OIDC-Authorization-Code-Flow. Das ID-Token kommt
direkt vom Token-Endpunkt (TLS + Client-Secret); geprüft werden `aud`, `iss`, `nonce`, `exp`.

**Identität bei Microsoft = `tid` + `oid`.** Die E-Mail-Adresse aus dem Token ist bei
mandantenübergreifenden Apps nicht verlässlich. Ein unbekanntes Microsoft-Konto erhält deshalb
nur auf zwei Wegen Zugang:

1. Es nimmt eine Einladung an (dann entsteht ein neues Konto ohne Passwort).
2. Ein bereits angemeldeter Benutzer verknüpft es unter „Konto“ mit seinem Konto.

Gibt es für die eingeladene Adresse schon ein Konto, wird es nicht per Microsoft übernommen:
Die Person meldet sich zuerst an und nimmt die Einladung dann an.

**Kein Zugang ohne Einladung.** Keine offene Registrierung. Die erste Organisation entsteht mit
`php artisan takto:create-organization`, das eine Admin-Einladung ausgibt.

**Mandanten.** `organizations`, `memberships` (Rolle: admin, planner, editor, viewer, trade;
`is_external`), `invitations`. Ein Konto kann mehreren Organisationen angehören. Die aktive
Organisation steht in der Sitzung; die Middleware `RequireOrganization` löst die Mitgliedschaft
auf und stellt sie der Anfrage bereit. Controller greifen nur über diese Mitgliedschaft auf
Daten zu, nie über eine Organisations-ID aus der Anfrage.

**Passwort-Login je Organisation abschaltbar** (`allow_password_login`). Eine solche Organisation
ist nur in einer per Microsoft angemeldeten Sitzung wählbar.

## Offen

- „Passwort vergessen“ und Passwort ändern.
- Oberfläche für die Organisationseinstellung `allow_password_login` (bisher nur Datenbankfeld).
- Audit-Log für Anmeldungen, Einladungen und Rollenänderungen.
- Zuordnung eines Externen zu Gewerk und einzelnen Projekten (kommt mit den Projekten).
- Zwei-Faktor-Anmeldung für Passwort-Konten.
