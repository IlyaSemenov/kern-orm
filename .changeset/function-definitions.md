---
"kern-migrations": minor
---

Add `defineFunction(name, parameters, definition)`, whose definition a migration exports for a later migration to import; `createFunction(definition)`, `dropFunction(definition)`, and `replaceFunction(from, to)` take definitions instead of the name, the parameters, and the SQL.
