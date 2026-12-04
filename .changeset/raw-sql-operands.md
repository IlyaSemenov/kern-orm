---
"kern-orm": minor
---

Remove the type arguments of `sql` and `joinSql`, use fragments directly in assignments, conditions, comparisons, and counts, and select their values with `sql(type)`.
Use `ScalarOperand` for an expression or a query of one value, including the grouping keys previously typed as `GroupTerm`.
