---
"@kern-orm/orchid-interop": minor
---

Require Orchid ORM 1.79.3 or later, where `$transaction` rejects when PostgreSQL did not commit, such as after a failed statement in `runInOrchidTransaction`, and concurrent queries keep the schemas of their own `$withOptions`.
