# 0006 – Planprüfung und Vorschläge

Status: angenommen (Release 1.5 „Kliemann“)

## Ausgangslage

Planer:innen wollen auf Fehler in der Logik hingewiesen werden (Estrich ohne Trockenzeit, Termine in
Gefahr, Gewerke gleichzeitig am selben Ort) und beim Anlegen eines Vorgangs den üblichen nächsten
angeboten bekommen, ohne dass sich etwas aufdrängt.

## Entscheidung

**Planprüfung.** Sie ist Teil der Engine und damit zweimal vorhanden (`checkPlan` in TypeScript,
`PlanChecks` in PHP), mit gemeinsamen Testfällen in `packages/scheduling/fixtures/checks`. Sie liest
einen berechneten Plan und gibt Befunde mit Code, Gewicht (Warnung oder Hinweis), Vorgang und Tagen
zurück; sie ändert nichts. Angezeigt wird sie im Browser auf dem Plan, der gerade auf dem Schirm
ist. Der Server ruft die PHP-Fassung noch nicht auf; sie ist für Benachrichtigungen und die
Projektübersicht vorgesehen.

Ob auf einen Vorgang eine Wartezeit folgen sollte, weiß die Engine nicht. Die Länge nennt das Gewerk
(`trades.waiting_days`); ob der einzelne Vorgang trocknen oder aushärten muss, entscheidet im
Browser sein Name (`needsWaiting`). Ohne diese Einschränkung meldete die Prüfung im Beispielprojekt
46 fehlende Wartezeiten, fast alle zu Unrecht (Ständerwerk, Rohinstallation).

**Vorschläge.** Drei Quellen, in dieser Rangfolge: eigene Einträge der Organisation, aus ihren
Plänen Gezähltes, eine Liste von Takto. Gelernt wird nur aus den Plänen der eigenen Organisation
und nur auf dem eigenen Server; ein Paar zählt ab zwei Vorkommen. Die Liste von Takto ist von Hand
aus üblichen Abfolgen zusammengestellt und enthält nur allgemeine Begriffe. Namen werden ohne Ort,
Nummer und Klammerzusatz verglichen (`TaskNames::key`).

Angeboten wird in der Seitenleiste eines Vorgangs, auf den noch nichts folgt, als gestrichelte
Knöpfe am Ende; ein Klick legt den Vorgang verknüpft dahinter an und lässt sich zurücknehmen. Unter
„Einstellungen“ oder direkt am Angebot lässt es sich abschalten. Die Einstellungen liegen im Browser
(`localStorage`): Sie ändern nichts am Plan und brauchen keine Tabelle.

## Folgen

- Eine neue Prüfung braucht beide Fassungen, einen Fall in den Fixtures und Texte in `i18n/checks.ts`.
- Die Namensregel für Wartezeiten ist grob und deutsch; mit weiteren Sprachen gehört sie überarbeitet.
- Einstellungen wandern nicht mit dem Konto auf ein anderes Gerät.
