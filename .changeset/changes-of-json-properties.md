---
"kern-orm": minor
---

Add `set(path, value)` and `remove(path)` to `jsonb` expressions, which change one property of a value, such as `config: field.config.set(["settings", "limit"], 5)` in an update.
