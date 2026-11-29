# Columns of declared rows in results

`columnsOf` takes a table, a view, or a table of `aliasOf`, and rejects rows of `declareRows`, also under their name of `rowsOf`, so a statement that returns the rows of a common table expression states the names and types of their columns in `select`, renames in the SQL each column whose physical name is not the name of its field, and writes the read expression of a type that has one:

```ts
const s = rowsOf(failedJob, "s")

await db.$query`
  WITH ${s} AS (...)
  SELECT ${s.id}, ${s.failedClaimId} AS "failedClaimId" FROM ${s}
`.select({
  id: t.integer,
  failedClaimId: t.bigint,
})
```

`columnsOf(s, "*")` of named rows would build the select list of the final query and the field of `select` from the declaration, as it does for a table of `aliasOf`.

- It needs `columnsOf` of the ORM to take a source that is not a `RowSource`: the function and its types read the keys of a table for the columns that tell a missing row of `nullable`, which declared rows do not have, so `nullable` would require `by`, as it does for a view; `createSqlColumns` of `kern-db`, which takes the columns and an optional key, needs no change.
- It must stay the list of the query that reads the rows: the list of the common table expression itself, such as of `RETURNING`, computes columns from expressions of the statement and names them by their physical names ([decision](../decisions/sql-queries/rows-of-sql-text.md)).
