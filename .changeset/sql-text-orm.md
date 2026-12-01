---
"kern-orm": minor
---

Replace the `script` tag of `kern-orm/db` with `sqlText`, which renders SQL text without parameters from a template of fragments or from one fragment, such as `sqlText(identifier(schema, table))`.
