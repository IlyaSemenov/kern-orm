---
"kern-orm": minor
---

Add `assumeNotNull`, which tells TypeScript that an expression is never `NULL`, such as a nullable column that the query filters by `not(field.hint.isNull())`.
