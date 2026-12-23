---
"kern-orm": minor
---

Add soft delete: with the `softDelete` option of `declareTable`, `delete` marks the records as deleted, and queries leave them out.
Use `onlyDeleted` to choose only the deleted records, or `includeDeleted` to add them to the others; `delete({ hard: true })` deletes the rows of the chosen records from the database.
