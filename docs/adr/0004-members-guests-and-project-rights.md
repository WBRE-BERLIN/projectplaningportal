# 0004 – Mitglieder, Gäste und Rechte im Projekt

Stand: Release 1.3 „Sverrisson“

## Ausgangslage

Bis 1.2 bestimmte allein die Rolle der Mitgliedschaft, was jemand darf. Externe sahen Projekte über eine Freigabe
(`project_access`), optional mit einem Gewerk. Das reicht nicht, wenn eine Firma nur ihre eigenen Vorgänge bekommen
und je Projekt anders gestellt sein soll.

## Entscheidung

- **Mitglieder** (`memberships.is_external = false`) gehören zur Organisation, sehen alle Projekte und handeln nach
  ihrer Rolle (Admin, Planer, Bearbeiter, Leser) im ganzen Projekt.
- **Gäste** (`is_external = true`) bekommen aus der Rolle nichts. Sie brauchen einen Platz im Projekt:
  - im **Management** (`project_participants`, Stufen Bearbeiter / Reporter / Betrachter): ganzes Projekt;
  - in einem **Team** (`project_teams`, Stufen Basis / Erweitert): nur die eigenen Vorgänge. Ein Team steht für eine
    Firma (`companies`), hat Gewerke (`project_team_trades`, ein Gewerk gehört im Projekt zu einem Team) und
    Mitglieder (`project_team_members`, eine Person ist im Projekt in einem Team oder im Management).
- **Eigene Vorgänge** eines Teams: Vorgänge, die ihm direkt zugewiesen sind (`tasks.team_id`), sonst die Vorgänge
  seiner Gewerke.
- **Einzelschalter:** Jede Stufe hat Standardrechte (`ProjectRights::LEVELS`). Je Person im Management und je Team
  lassen sich einzelne Rechte an- oder abschalten; gespeichert wird nur die Abweichung von der Stufe.
- **Sicht:** Je Team steht fest, ob es den ganzen Plan sieht (`whole_plan`, Details nur bei eigenen Vorgängen) oder
  nur die eigenen Vorgänge mit den Ebenen darüber. Die Engine rechnet immer den ganzen Plan; ausgelassen wird erst
  in der Antwort.
- **Eine Stelle prüft:** `App\Support\ProjectRights` (über `rights()`, `taskFor()`, `scheduleFor()` im Trait
  `ScopesToOrganization`). Der Client bekommt dasselbe als `access` und bietet nichts an, was der Server ablehnt.
- Das Projekt selbst zu planen (Projekt, Kalender, Gewerke, Basispläne, Varianten, Beteiligte) bleibt bei den
  Planern der Organisation. Gäste sehen keine Varianten.
- Einladungen können den Platz im Projekt mitbringen (`invitations.placement`); er entsteht beim Annehmen.

## Folgen

- `project_access` wird nicht mehr gelesen; die Migration überführt die Einträge (Rolle „Gewerk“ mit Gewerk → Team
  „Basis“, ohne Gewerk → Reporter im Management, sonst Bearbeiter bzw. Betrachter).
- Die Rolle „Gewerk“ hat für Mitglieder keine eigene Wirkung mehr (wie Leser).
- Teams dürfen wie bei Koppla Dateien an eigene Vorgänge hängen und Fertigmeldungen abgeben; abgeschlossen ist ein
  Vorgang erst nach Bestätigung durch jemanden, der das ganze Projekt bearbeitet.
- Offen: Erweiterte Teams bearbeiten ihre Vorgänge im Client über die Seitenleiste; Ziehen und Anlegen auf der
  Planfläche ist für sie noch nicht freigeschaltet (der Server erlaubt es bereits).
