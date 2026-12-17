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

- It takes rows under their name of `rowsOf` and keeps rejecting their declaration: the statement names the rows wherever it reads them, and `rowsOf` is the only source of the name.
- It needs `columnsOf` of the ORM to take a source that is not a `RowSource`: the function and its types read the keys of a table for the columns that tell a missing row of `nullable`, which declared rows do not have, so `nullable` would require `by`, as it does for a view; `createSqlColumns` of `kern-db`, which takes the columns and an optional key, needs no change.
- Types read the record from the references of the named rows, the value of the expression under each key, rather than from a type parameter of `RowsName` that names the declaration.
  A member of the declaration would break the [contract of `NamedRows`](../contributing/architecture/types.md#parameters-and-sql-fragments), by which a parameter takes rows whose references are assignable: checked in a prototype, rows of a column of `text` stop being assignable to rows of a column of `varchar`, whose type definitions differ, by `with`, where their references do not.
  At runtime, `RowsName` keeps the declared columns in a private field, for their physical names and types.
- `"*"` selects every column of the declaration that the rows were named from, whereas a parameter typed by `NamedRows` also takes rows of more columns: a function that selects `"*"` of its parameter then selects columns that the type of its record does not have, which `SELECT DISTINCT` compares too, so a function that needs the columns of its parameter alone must list their keys.
- The signature of `columnsOf` keeps `NoInfer` of its return type ([decision](../contributing/decisions/sql-queries/columns-of-return-type.md)), and `bench:types` must show what the calls of tables cost with the wider source.
- It must stay the list of the query that reads the rows: the list of the common table expression itself, such as of `RETURNING`, computes columns from expressions of the statement and names them by their physical names ([decision](../contributing/decisions/sql-queries/rows-of-sql-text.md)).
