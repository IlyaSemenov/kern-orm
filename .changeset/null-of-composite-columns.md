---
"kern-orm": minor
---

Fix `null` in object conditions and `matches` also matching a composite value whose fields are all `NULL`; `isNull()` still matches such a value.
