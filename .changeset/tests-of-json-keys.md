---
"kern-orm": minor
---

Add `hasKey(key)`, `hasAnyKey(keys)`, and `hasAllKeys(keys)` to `jsonb` expressions, which test the keys of an object, and `containedIn(value)`, which tells whether another value contains it, such as `field.config.get("choices").containedIn(["Yes", "No"])`.
