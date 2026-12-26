# Statements of a filter that is `FALSE`

A query of rows, an update, and a delete whose filter as a whole is the constant `FALSE`, such as of `in([])`, resolve without a statement, as those of `none` do:

```ts
await db.form.where(form => form.id.in([])).select("id") // []
await db.form.where(form => form.id.in([])).delete() // 0
```

Code often filters by a list from a request or an earlier query, which may be empty, so the statement would cost a round trip for a known result.
`insertMany` without records resolves without its statement for the same reasons, whatever fields it returns: PostgreSQL rejects an aggregate there also with records.
The check reads the filter after `and`, `or`, and `not` reduce their constants, so an empty list in one branch of an `or` skips nothing.

PostgreSQL does not see the statement, so it checks no privileges and raises no errors, such as of a missing column.
It also runs the triggers `FOR EACH STATEMENT` of a table for an update or a delete of no rows ([PostgreSQL](https://www.postgresql.org/docs/18/trigger-definition.html)), but not for a skipped one: a trigger that records each attempt to delete records one by a list of missing keys and none by an empty list.
The choice accepts this for one rule for equal filters, whichever call they come from, and for no round trip where the result is known.

- Alternative: sending every statement apart from those of `none`.
  - Privileges, errors, and triggers do not depend on the length of a list.
  - Code that wants no needless statement has to check the list before each query.
- Alternative: skipping only selects, and an update and a delete only of `none`.
  - It keeps the triggers of an update and a delete by an empty list.
  - The same filter behaves in two ways, which users have to know, and the filters need a mark of `none`.
- Alternative: resolving also an aggregate query and a query of `exists` without a statement, such as `count` to `0` and `exists` to `false`.
  - It saves their round trip.
  - The value of an aggregate without rows depends on the aggregate, and a fallback of `coalesce` may be an expression that only PostgreSQL evaluates, so only some aggregates could skip their statement.

A select without groups that aggregates its rows returns a row even of a filter of `FALSE`, so it runs.
kern-orm does not parse SQL fragments, and taking an aggregate for another fragment would lose its row silently, so such a select with any fragment in its fields or its order runs, at the cost of a needless statement.
An update with values or a delete with a fragment of `sql` in the fields that it returns runs too, so it fires the triggers.
