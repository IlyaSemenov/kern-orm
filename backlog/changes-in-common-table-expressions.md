# Changes in common table expressions

A statement that changes rows in `WITH`, whose returned rows the rest of the statement reads:

```ts
const inserted = cte(
  db.view.insertMany(views).onConflict("formId", "userId").doNothing().select("formId"),
)
```

The value is that of [`cte`](../contributing/architecture/queries/sources.md#common-table-expressions) of a query, read by `from` and joins.
Alternatively, a function lists the changes around the query, such as `withChanges({ removed, audit }, ({ removed }) => from(removed).count())`, so that a change does not depend on a read of its rows.
Only a change that returns fields, with `RETURNING`, has rows to read.

An example that also needs [values before an update](values-before-an-update.md), a [partial unique key](partial-unique-keys.md), and an [update from a query](update-from-a-query.md) is replacing the reactions of a user to a comment and changing its counters by the difference, in one statement.

- PostgreSQL allows such a definition only at the start of the whole statement, so not in a query that SQL text interpolates.
- PostgreSQL makes the change also when nothing reads its rows, so the statement needs a way to take a change that it does not read, and `canSkipStatement` must not skip a statement that has one.
- A query of `cte` that locks rows, which the rest of the statement changes, such as `WITH locked AS (SELECT ... FOR UPDATE) UPDATE ...`, belongs here: `cte` rejects a row lock.

In other projects:

- Kysely: the query of `with` can insert, update, or delete rows ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/query-creator.ts#L560-L700)).
- Orchid ORM: the query of `with` can create, update, or delete records, and the rest of the statement reads the fields that it selects ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/basic-features/cte/cte.query.ts#L219-L244), [source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/sql/to-sql.ts#L175-L191)).
- SQLAlchemy: `cte()` of an insert, an update, or a delete gives a source of the rows of its `returning`, and `add_cte` adds a definition that the statement does not read ([source](https://github.com/sqlalchemy/sqlalchemy/blob/rel_2_1_9/lib/sqlalchemy/sql/selectable.py#L2619-L2696)).
