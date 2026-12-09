---
"kern-orm": patch
---

Fix wrong result types of queries with a helper that filters after `map` and `take`: the result of an optional query lacked `undefined`.
