---
"kern-orm": patch
---

Fix `after` and `before` skipping records when the query sorts by a nullable column of a composite type without `isNull()` or `isNotNull()` before it.
