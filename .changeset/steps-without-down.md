---
"kern-migrations": minor
---

`rollback` and `redo` reject a migration that has a step without `down` instead of skipping the step, and `verifyMigrations` applies it without rolling it back; pass `down: null` for a step that has nothing to undo.
