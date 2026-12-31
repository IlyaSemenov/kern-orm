---
"kern-orm": minor
---

Add `cast(value, type)`, which converts an expression to another PostgreSQL type, such as `cast(field.config.getText("limit"), t.integer).gt(3)`.
