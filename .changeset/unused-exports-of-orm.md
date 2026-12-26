---
"kern-orm": minor
---

Remove `createStatement` and `compare`: write a statement as `{ text, parameters }`, and a comparison in a custom operator with `sql` and `param(self, value)`.
Import `toDriverError` and `DriverErrorFields` from `kern-orm/db`, and `isType` from `kern-orm/db/builder`.
