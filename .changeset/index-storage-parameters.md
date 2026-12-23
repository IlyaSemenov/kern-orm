---
"kern-migrations": minor
---

Add the `with` option to `createIndex` and `dropIndex` to specify index storage parameters, such as `with: "fastupdate = off"` for a GIN index.
