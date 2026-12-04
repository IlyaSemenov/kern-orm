---
"kern-orm": patch
---

Fix invalid TypeScript declarations when a library exports a bound generic operator such as `column.eq.bind(column)`.
