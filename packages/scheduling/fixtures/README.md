# Golden-Test-Fixtures

Jede Datei `*.json` enthält `{ "input": ScheduleInput, "expected": ScheduleResult }`.
Die TypeScript-Engine (`packages/scheduling`) und die PHP-Engine (`apps/api/app/Scheduling`)
müssen für jedes Fixture exakt `expected` liefern. Noch sind keine Fixtures vorhanden.
