---
"kern-orm": patch
---

Fix `sum` rejecting a fractional result when adding averages of `smallint` or `integer` values, as in `db.field.groupBy("formId").sum(field => avg(field.position))`.
