---
"kern-orm": patch
---

Fix error TS4058 in a module that exports a generic function returning an aggregate of a callback, such as `from(table).max(row => row.position)`.
