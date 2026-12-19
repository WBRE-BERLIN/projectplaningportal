# 0007 – Hilfe und Sprachen

Status: angenommen (Release 1.6 „Sidka“)

## Ausgangslage

Auf der Baustelle arbeiten Menschen mit Takto, die nicht alle Deutsch lesen, und nicht alle sind
im Terminplanen geübt. Gewünscht sind Deutsch, Englisch und Türkisch sowie eine Hilfe: global mit
Suche, zu jeder Seite, und kurze Erklärungen an einzelnen Feldern.

## Entscheidung

**Sprachen.** Die Texte bleiben TypeScript-Objekte ohne Bibliothek. Deutsch ist die Quelle; jede
weitere Sprache ist ein Objekt derselben Form (`typeof`), sodass ein fehlender Text die Typprüfung
bricht. Ein Test vergleicht zusätzlich die Schlüssel dort, wo der Typ sie nicht erzwingt.

Die Sprache ist eine Wahl des Browsers und wird beim Laden einmal gelesen. Ein Wechsel lädt die
Seite neu. Das ist gröber als ein Wechsel im laufenden Betrieb, aber sicher: Kein Text, der in
einer Konstante oder im Abfrage-Cache steht, bleibt in der alten Sprache stehen. Am Konto wird die
Sprache nicht gespeichert; dafür bräuchte der Server sie, und er verschickt bisher ohnehin nur
deutsche E-Mails und Exporte.

Inhalte der Nutzer (Namen von Vorgängen, Gewerken, Sequenzen, Vorschlägen) werden nicht übersetzt.
Die Namensregeln der Planprüfung und der Vorschläge kennen nur deutsche Begriffe.

**Hilfe.** Die Artikel sind Daten (Titel, Kurzfassung, Suchwörter, Absätze, Schritte, Tipps) je
Sprache, ohne HTML. Die Suche läuft im Browser über alle Artikel. Welche Artikel zu einer Seite
gehören, steht an einer Stelle (`topicsFor`). Das Fragezeichen in der Leiste öffnet die Hilfe zur
offenen Seite als Leiste rechts, ohne die Seite zu verlassen.

## Folgen

- Jeder neue Text kostet drei Einträge. Die Übersetzungen ins Englische und Türkische sind nicht
  von Muttersprachlern gegengelesen.
- E-Mails, PDF und XLSX bleiben deutsch, bis die Sprache am Konto liegt.
- Die Hilfe ist Teil des gebauten Frontends und offline lesbar.
