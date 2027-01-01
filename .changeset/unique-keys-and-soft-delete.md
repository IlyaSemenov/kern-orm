---
"kern-orm": minor
---

Support unique indexes that leave out the deleted records of a table with soft delete, declared in `declareTable` as `unique: [{ columns: ["email"], where: { deletedAt: null } }]`, in `findBy`, `upsert`, `onConflict`, relations `one`, and `findSchemaMismatches`.
