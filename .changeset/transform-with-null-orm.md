---
"kern-orm": minor
---

Add `transformWithNull` to convert application values to and from SQL `NULL`, including values used in object filters.
Replace `type.nullableAs(decodeNull)` with `type.nullable().transformWithNull({ decodeNull })`.
