---
"kern-migrations": minor
---

Add `initialDefault` to the columns of `addColumn`, `dropColumn`, `addColumns`, `dropColumns`, and `alterTable`: it fills the column for existing rows without keeping a default.
