---
"kern-orm": patch
---

Fix the type error of `isNull()` and `isNotNull()` on a result of arithmetic, such as `item.price.add(1).isNull()`.
