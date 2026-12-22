---
"kern-db": patch
"kern-orm": patch
---

Fix a race that could let a transaction in a session commit without an unawaited statement that failed with `ConnectionError`.
