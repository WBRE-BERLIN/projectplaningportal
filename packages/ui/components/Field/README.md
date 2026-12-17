# Field

Formularfelder. Jedes Feld ist `.tk-field` mit `.tk-label`, dem Control (`.tk-input`, `.tk-select`, `.tk-textarea`) und optional `.tk-hint` oder `.tk-error`. Fehler: `aria-invalid="true"` am Control plus Fehlertext mit Icon – nie nur Farbe. `.tk-seg` für 2–4 exklusive Optionen (Abhängigkeitstyp), `.tk-stepper` für Arbeitstage/Versatz, `.tk-check` und `.tk-switch` für Ja/Nein. Datumswerte immer als `YYYY-MM-DD` speichern, in der UI `TT.MM.JJJJ` anzeigen.
