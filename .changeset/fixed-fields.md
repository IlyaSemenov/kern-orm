---
"kern-orm": minor
---

Rename `literal` of `kern-orm`, which fills a selected field with a value from code, to `fixed`, its type `Literal` to `Fixed`, and the property `literal` of that type to `value`; `literal` of `kern-orm/db` and `kern-db`, which writes a value into SQL text, keeps its name.
