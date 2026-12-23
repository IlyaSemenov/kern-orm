---
"kern-migrations": minor
---

`rollback`, `redo`, and `verifyMigrations` reject a migration that has a step without `down` instead of skipping the step; pass `down: null` for a step that has nothing to undo.
