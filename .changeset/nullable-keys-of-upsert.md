---
"kern-orm": patch
---

Reject a key of `upsert` that may be `NULL`, such as a query for a nullable column of the key, which could insert another record on each call.
