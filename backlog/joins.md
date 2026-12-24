# Joins

Queries with joined tables.

## Preliminary decisions

```ts
const fields = await db.field
  .leftJoin({ form: db.form }, field => field.$joined.form.id.eq(field.formId))
  .orderBy(field => field.$joined.form.name)
  .select("label", field => ({
    formName: field.$joined.form.name,
  }))
// fields: { label: string; formName: string | null }[]
```

- `join` and `leftJoin` take an object of one source, whose key names it, as `$select` takes fields by their keys, so that a query can join the same table twice.
  They take a query of a table without clauses other than `includeDeleted` first, and a query with clauses once [queries can be sources](queries-as-sources.md), such as a [query of groups](../contributing/architecture/queries/aggregates.md#groups) of the rows with the largest sums.
- The callbacks receive the columns of the joined sources under `$joined`, as [`$through`](../contributing/decisions/schemas/many-to-many-relations.md#columns-of-the-join-table) gives those of a join table: `having` and `orderBy` already have the selected fields as the second parameter.
- `join` and `leftJoin` apply to a query of many rows, also after `limit`, `offset`, and `distinctOn`, since methods give clauses of one `SELECT` in any order, as `where` after `limit` does.
  The limit then counts the joined rows; joining the rows of a page chosen before the join needs a query as a source.
- The condition of a join is a Boolean expression, a query of one Boolean value, or a callback that returns either, and not an object of column values, whose key could name both a relation and a joined source.
  A condition on several columns of a source is `matches(field.$joined.form, { published: true })`.
- Object conditions of `where` and column keys address only the table of the query and its relations.
- The columns of a source of `leftJoin` are nullable in types, except in its own `ON` condition.
- The default scope of a joined table, such as of soft delete, is part of `ON`.
- `update`, `delete`, `insert`, and `upsert` reject a query with joins at runtime, as they reject one with an order or a limit.
- A [row lock](../contributing/architecture/queries/locks.md) locks only the rows of the table of the query, by `OF`, as for a relation through a table.

## Results of a prototype

A prototype ran queries with `join` and `leftJoin` of tables in PostgreSQL with the existing compiler, including queries with groups, `count`, and nested queries after an offset.
Queries in `ON` fail to compile, because the prototype does not lower them, and a source of another `Db` is accepted, because it does not check the `Db`; both belong to lowering.

- In types, the joined columns are only in the `refs` of the schema context, so the state of a query has no new part.
- Of the 122 counts of `bench:types`, 116 did not change, and those of 6 helpers grew by 0.4% to 1.3%.
  A query of `where` and `select` with a callback took 813 instantiations without a join, 1109 with `join`, and 1412 with `leftJoin`.
- The emitted declaration of a query repeats the whole type of the query of each joined source; keep only its table in the state.

## Open questions

- [`after` and `before`](../contributing/architecture/queries/sorting.md#rows-after-the-values-of-sort-keys) reject a sort key of a joined column, as of `$through`; decide whether they need it.
- Whether a row lock can also lock the rows of joined sources; PostgreSQL rejects it for the nullable side of an outer join.
- Whether the columns of a source of `leftJoin` can be selected as one record that is `null` without a match, as `nullable` of `columnsOf` gives it.
- Whether `RIGHT JOIN`, `FULL JOIN`, and `CROSS JOIN` are needed.
- Sorting by a field of a related record, such as fields by the name of their form, is a [scalar subquery](../contributing/architecture/queries/sorting.md) of the relation in `orderBy`; benchmark a join against it, such as with an index of the order.
