---
"kern-orm": patch
---

Fix the type error of `param`, `sql`, and `caseWhen` with a JSON type of `transform` that stores values without keys, such as `t.jsonb.of<number>().transform(...)`.
