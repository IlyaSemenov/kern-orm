---
"kern-orm": patch
---

Fix `none()` dropping an aggregate row when `unsafeSql` contains the aggregate or a nested SQL fragment aggregates an outer column, such as `count(name)`.
