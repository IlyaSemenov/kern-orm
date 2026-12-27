# Rows of SQL fragments as sources

A SQL fragment with declared columns as a source of `from`, `join`, and `cte`, such as `unnest` of an array, `jsonb_array_elements` of a column of the row, or a list of `VALUES`:

```ts
const minimum = declareRows({ visibility: t.text, roles: t.array(t.text) })

// A sketch: `asRows` stands for a name to choose.
const visibilities = asRows(minimum, sql`VALUES ${rows}`)

db.form.join({ minimum: visibilities }, form => form.$joined.minimum.visibility.eq(form.visibility))
```

Until then, such a query is a [SQL statement](../docs/orm/queries/sql-statements.md) as a whole, with `rowsOf` for its rows.

- [`declareRows`](../docs/orm/queries/sql-tables.md) declares the columns; `from` keeps rejecting declared rows without SQL, and the source takes no mutations.
- In the callback of `join`, the fragment may read the row, as the queries [joined for each row](../docs/orm/queries/joins.md#a-query-for-each-row) do.
- The values of `VALUES` have no column to type them, as in [updating records with values of each](updating-records-with-values-of-each.md), which could use such a source of typed records.
- Such sources can come in a minor version of 1.x.
  In a prototype, the function returned a query, as `from(query)` does, whose table is `QueryRows` of the declared columns that reads no table, so that `join`, also with a callback, `cte`, `unionAll`, and `$execute` took it without a change of their types.
  It needs no new kind of source in types, only a node for the SQL in place of the queries of `QueryRowsNode`.
- Decide how a declared column finds its column in SQL: by the list of an alias, `AS minimum (visibility, roles)`, as in the prototype, which `VALUES` needs, or by its name.
- `fromSql` of a query of Orchid ORM takes the types of columns and a SQL fragment.
