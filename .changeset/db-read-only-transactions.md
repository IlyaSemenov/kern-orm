---
"kern-db": minor
---

Add the `readOnly` and `deferrable` options of `database.transaction()`, such as `database.transaction(callback, { readOnly: true })` to prevent accidental writes when generating a report.
