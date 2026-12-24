---
"kern-db": minor
---

Move the TypeScript types that only emitted declarations name, such as `SqlQueryState`, from the root to `kern-db/internal`, whose types may change in any minor version, and those for query builders, such as `ResultRows`, to `kern-db/builder`.
