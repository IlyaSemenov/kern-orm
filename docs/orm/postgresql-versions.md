# PostgreSQL Versions

By default, kern-orm writes SQL for PostgreSQL 19.
If your server runs PostgreSQL 17 or 18, pass its major version to `createDatabase`:

```ts [src/db.ts]
const database = createDatabase({
  driver: postgresJsDriver(postgres(process.env.DATABASE_URL!)),
  postgresVersion: 17,
})
```

kern-orm does not detect the version of the server when it chooses the SQL of a query.
Without the option, [`upsert` without values and `doSelect`](#upsert-without-values-and-doselect) fail on PostgreSQL versions older than 19 with a syntax error; the SQL of other queries does not depend on the option.

After you upgrade the server to PostgreSQL 19, remove the option to use the SQL of that version.

## `upsert` without values and `doSelect`

`upsert({})` and `insert(...).onConflict(...).doSelect()` insert a missing record and leave an existing one unchanged, and can [return the fields of either](./queries/mutations#records-that-already-exist).
On PostgreSQL 19, they take one statement.
With `postgresVersion` of an older server, they run an insert and then, if the record already exists, a select that reads it, in the current transaction or in one of their own.

The select finds the record by the key that you pass, so pass its values as the table stores them, such as a phone number that is already normalized.
If the column rounds a value of the key, a trigger changes it, or the index of the key compares values differently from the column, such as by ignoring case, the select may find no record or another one.

For an existing record that a policy of row-level security hides from the query, they reject with `NotFoundError` when the policies allow the new record, whereas PostgreSQL 19 rejects with the error of the policy.

`toSQL` and `$compile` return a single statement, so for these mutations they always give the one for PostgreSQL 19.
To see the statements that run on an older server, [log them](./logging).

## Queries that require PostgreSQL 19

These queries fail on PostgreSQL versions older than 19, also with `postgresVersion`:

- `upsert` without values and `doSelect` whose key contains a query or another expression, such as `coalesce` or an `sql` fragment, rather than values passed directly or with `param`.
- `doSelect` whose key includes a column that the insert leaves to a default of the database, such as a generated `id`.
- `insertMany` of one or more records with `doSelect`; call `insert` with `doSelect` for each record instead.
- A query that [groups by an expression](./queries/aggregates#keys-of-expressions), such as the day of a submission, when a nested query in it uses that expression too.

## Queries that require PostgreSQL 18

On PostgreSQL 17, [`cast`](./queries/expressions#converting-to-another-type) of a `jsonb` value to a number or a Boolean value fails when the value is a JSON `null` value, while newer versions give `NULL`.
A property that you read with `get` or `getText` is `NULL` then on every version, so its conversion does not fail.
