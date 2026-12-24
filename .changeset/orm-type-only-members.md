---
"kern-orm": minor
---

Remove the type-only properties `types` of queries and column types, `transformed` of queries returned by `transform`, and `hasKey` of `columnsOf` results.
Use `ResultOf<typeof query>` for the type of a row or value.
