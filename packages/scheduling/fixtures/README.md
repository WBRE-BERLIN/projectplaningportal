# Golden-Test-Fixtures

Jede Datei `*.json` enthält `{ "description", "input": ScheduleInput, "expected": ScheduleResult }`
(Typen in `../src/types.ts`). Die TypeScript-Engine (`packages/scheduling`) und die PHP-Engine
(`apps/api/app/Scheduling`) müssen für jedes Fixture exakt `expected` liefern.

Die erwarteten Werte sind von Hand nachgerechnet, nicht aus einer der beiden Engines erzeugt.
Neue Fälle genauso anlegen: erst von Hand rechnen, dann beide Engines dagegen laufen lassen.
