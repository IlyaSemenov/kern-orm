---
"kern-orm": patch
---

Fix aggregates and `exists` failing or reading wrong groups or pages when a query groups or sorts by selected expressions, such as a count of related records or `random()` under several keys.
