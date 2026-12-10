---
"kern-db": patch
"kern-orm": patch
---

Fix queries returning `NaN` for nonnumeric text or zero for blank text in number fields instead of raising `ResultDecodeError`.
