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
- Decide how a declared column finds its column in SQL: by the list of an alias, `AS minimum (visibility, roles)`, or by its name.
- `fromSql` of a query of Orchid ORM takes the types of columns and a SQL fragment.
