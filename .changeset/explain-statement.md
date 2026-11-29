---
"kern-db": minor
"kern-orm": minor
---

Add `explainStatement()` to `kern-db/testing` and `kern-orm/testing`: it executes a statement with `EXPLAIN ANALYZE` under its generic or custom plan in a transaction that rolls back, and returns the plan with its times, shared buffer blocks, and a method that finds its nodes.
