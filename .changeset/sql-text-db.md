---
"kern-db": minor
---

Replace the `script` tag with `sqlText`, which renders SQL text without parameters from a template of fragments, such as `` sqlText`COMMENT ON TABLE ${identifier(table)} IS ${literal(comment)}` ``, or from one fragment, such as `sqlText(identifier(schema, table))`.
