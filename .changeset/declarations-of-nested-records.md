---
"kern-orm": patch
---

Fix error TS4023 in a module that exports a helper whose `map` puts the record inside its result, such as `map(row => ({ form: row }))`, or a query that uses the helper.
