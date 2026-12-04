---
"kern-orm": minor
---

Add `assumeNotNull()` to SQL fragments without a type so comparisons, the `coalesce` function, and the query method `.coalesce()` can infer a result without `null` when the SQL guarantees a value.
