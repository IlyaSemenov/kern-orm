---
"kern-db": minor
---

Add `transformWithNull` to convert application values to and from SQL `NULL`.
Replace `type.nullableAs(decodeNull)` with `type.nullable().transformWithNull({ decodeNull })`.
