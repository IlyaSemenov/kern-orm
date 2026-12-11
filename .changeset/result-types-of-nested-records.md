---
"kern-orm": patch
---

Fix the result type of a helper whose `map` nests the record, such as `map(row => ({ form: row }))`, to no longer expose an internal symbol property.
