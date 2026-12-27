# Queries

Start a query from a table of a `Db`, such as `db.form`, and await it to execute it:

```ts
const forms = await db.form.where({ published: true }).select("id", "name")
// forms: { id: string; name: string }[]
```

A method never changes the query it is called on, so a query can be extended in several ways without affecting the others.

## Guides

- [Selecting](./selecting): choose the fields of records, take one row, get plain values, check whether rows exist, load several queries at once, or convert results in code.
- [Filtering](./filtering): find records by column values, operators, related records, values of other queries, and SQL conditions.
- [Sorting and Pagination](./sorting): sort rows by columns, get them page by page or after a record, or sort them by expressions and related records.
- [Related Records](./relations): load the related records of each row in the same query.
- [Joins](./joins): combine the columns of several tables in the rows of one list, and filter, sort, and group by them.
- [Inserting, Updating, and Deleting](./mutations): change records and get the fields of the changed ones.
- [Aggregates and Grouping](./aggregates): count rows and compute other aggregates, also of each group of rows, and filter and sort the groups by them.
- [Queries as Sources](./queries-as-sources): filter, sort, group, or join the rows that a query gives.
- [Unions of Queries](./unions): combine the rows of several queries in one list.
- [Common Table Expressions](./common-table-expressions): read the rows of a query in several places of one statement.
- [Composing and Reusing Queries](./composing): add clauses and fields conditionally, or reuse a query, even when its `Db` is known only at runtime.
- [Helpers](./helpers): share clauses, such as the fields to select, across queries of a table.

Build values and write SQL:

- [Operators](./operators): see which operators each type has for conditions and computed values.
- [Expressions](./expressions): replace `NULL`, take the largest or the smallest of several values, choose a value by conditions, select a constant, use the value of another query, or define an expression once and reuse it across queries.
- [SQL Fragments](./sql-fragments): write a condition, a value, or an order in SQL inside a query, and share such parts of SQL.
- [SQL Statements](./sql-statements): run SQL that queries do not cover, such as a recursive query, get its rows, or run a script of several statements.
- [Tables in SQL Statements](./sql-tables): refer to the columns of tables and common table expressions by their keys, and get the rows of tables as records.

## Execution

A query is not a Promise: building it executes nothing, and each `await` executes it again, in the [transaction](../transactions) that is current at that moment; see [Reusable queries](./composing#reusable-queries).

To pass a query where a `Promise` is required, call its `then()`, which executes it and returns the Promise of its result, such as `db.form.count().then()`.

A query also has `catch` and `finally` of a Promise, and calling either executes the query as `await` does.
This also applies to the queries of [`db.$query`](./sql-statements).

```ts
const forms = await db.form
  .where({ published: true })
  .select("id", "name")
  .catch(handleError)
  .finally(cleanup)
```

This chain executes the query once, because `finally` is called on the Promise that `catch` returns, while each call of `then`, `catch`, or `finally` of the query itself executes it again.
A statement that PostgreSQL rejects aborts its transaction also when `catch` handles the error; see [Errors](../errors).
