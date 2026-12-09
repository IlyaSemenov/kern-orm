---
"kern-orm": patch
---

Fix a type error when calling a method, such as `exists()`, on a query of a required relation after a helper that filters it only in some branches.
