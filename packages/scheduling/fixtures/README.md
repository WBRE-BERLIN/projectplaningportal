# Golden-Test-Fixtures

Jede Datei `*.json` enthält `{ "description", "input": ScheduleInput, "expected": ScheduleResult }`
(Typen in `../src/types.ts`). Die TypeScript-Engine (`packages/scheduling`) und die PHP-Engine
(`apps/api/app/Scheduling`) müssen für jedes Fixture exakt `expected` liefern.

Die erwarteten Werte sind von Hand nachgerechnet, nicht aus einer der beiden Engines erzeugt.
Neue Fälle genauso anlegen: erst von Hand rechnen, dann beide Engines dagegen laufen lassen.

## Feiertage

`holidays/cases.json` enthält `{ "cases": [{ "region", "year", "expected": [{ "date", "name" }] }] }`:
die gesetzlichen Feiertage eines Bundeslands in einem Jahr, aus den amtlichen Kalendern übernommen.
Beide Engines (`src/holidays.ts`, `app/Scheduling/Holidays.php`) müssen sie exakt liefern.
