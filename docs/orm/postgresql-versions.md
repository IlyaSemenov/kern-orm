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
Without the option, [`upsert` without values](./queries/mutations#records-that-already-exist) fails on PostgreSQL 17 and 18 with a syntax error; the SQL of other queries does not depend on the option.

After you upgrade the server to PostgreSQL 19, remove the option to use the SQL of that version.

## Keeping an existing record

On PostgreSQL 19, `upsert` without values takes one statement.
With `postgresVersion` of an older server, it runs an insert and then, if the record already exists, a select that reads it, in the current transaction or in one of their own.

The select finds the record by the key that you pass, so pass its values as the table stores them, such as a phone number that is already normalized.
If the column rounds a value of the key or a trigger changes it, the select may find no record or another one.

For an existing record that a policy of row-level security hides from the query, `upsert` rejects with `NotFoundError` when the policies allow the new record, whereas PostgreSQL 19 rejects with the error of the policy.

`toSQL` and `$compile` return a single statement, so for this `upsert` they always give the one for PostgreSQL 19.
To see the statements that run on an older server, [log them](./logging).

## Queries that require PostgreSQL 19

These queries fail on PostgreSQL 17 and 18, also with `postgresVersion`:

- `upsert` without values whose key contains a query or another expression, such as `coalesce` or an `sql` fragment, rather than values passed directly or with `param`.
- A query that [groups by an expression](./queries/aggregates#keys-of-expressions), such as the day of a submission, when a nested query in it uses that expression too.
