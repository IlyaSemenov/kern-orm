---
"kern-orm": minor
---

Support partial unique indexes that leave out `NULL`, declared in `declareTable` as `unique: [{ columns: ["formId", "userId"], where: { userId: notNull } }]`, in `onConflict`, `upsert`, and `findSchemaMismatches`.
