---
"kern-orm": patch
---

Fix `orderBy`, `groupBy`, and `distinctOn` taking the wrong field when a query selects the same expression, such as `random()`, under several keys.
