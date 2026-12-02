---
"kern-db": minor
---

Add `prepare()` to queries of SQL text and a `prepare` option to `createStatement`, which let the postgres.js driver run a statement that runs often as a prepared statement of its connection; the node-postgres and Bun SQL drivers run it unprepared.
