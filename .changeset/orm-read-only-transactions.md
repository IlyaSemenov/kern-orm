---
"kern-orm": minor
---

Add the `readOnly` and `deferrable` options of `db.$transaction()`, such as `db.$transaction(callback, { readOnly: true })` to prevent accidental writes when generating a report.
