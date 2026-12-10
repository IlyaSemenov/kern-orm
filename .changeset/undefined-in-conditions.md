---
"kern-orm": patch
---

Fix the error of a filter such as `where({ id: undefined })` not naming the column or pointing at the call.
