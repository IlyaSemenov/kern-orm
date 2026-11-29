---
"kern-migrations": minor
---

Add `defineView(name, query, options)`, whose definition a migration exports for a later migration to import; `createView(definition)`, `dropView(definition)`, and `replaceView(from, to, { rollback })` take definitions instead of the name, the query, and the options of the view.
