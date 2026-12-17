# @takto/ui

Takto UI Kit – Tokens und CSS-Klassen ohne Framework-Abhängigkeit.

- `tokens.json` – Quelle aller Werte (Farben hell/dunkel, Schrift, Abstände, Radien, Schatten, Größen).
- `tokens.css` – daraus erzeugte CSS-Variablen. Nicht von Hand ändern.
- `takto.css` – Komponenten-Klassen mit Präfix `tk-`.
- `components/<Name>/` – je Komponente eine Richtlinie (`README.md`) und ein HTML-Beispiel (`preview.html`).
- `GUIDELINES.md` – Regeln für Sprache, Farbe, Typografie, Form.

Verwendung: erst `tokens.css`, dann `takto.css` laden; Theme über `data-theme="light|dark"` am `<html>`.
