---
"kern-orm": minor
---

Queries, updates, and deletes whose filter reduces to `FALSE`, such as `in([])`, skip the database as with `none()`, so they do not fire statement-level triggers.
