---
"kern-migrations": minor
---

Add `adopt.require` to `adoptOrCreate`, so that a query or a function can reject an existing schema, such as when the previous migrator has not applied its last migration.
