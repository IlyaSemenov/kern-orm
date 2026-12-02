# SQL Queries and Scripts

Write a statement with the `database.query` template and await it:

```ts
const updatedCount = await database.query`UPDATE form SET published = true WHERE id = ${formId}`
// updatedCount: number
```

It resolves to the number of rows that PostgreSQL reports for the statement, such as the updated rows.
To require exactly one such row, such as when updating a record by its key, add `take`: it rejects with `NotFoundError` without the row, unless you add `optional`.

Interpolated values become query parameters, and [`sql` fragments](#sql-fragments) stay SQL.
The statement runs in the current [transaction](./transactions).

## Rows

To get the rows that the statement returns, pass the types of their columns from `kern-db/types` to `select`:

```ts
import * as t from "kern-db/types"

const forms = await database.query`SELECT id, name, published FROM form ORDER BY name`.select({
  id: t.uuid,
  name: t.text,
  published: t.boolean,
})
// forms: { id: string; name: string; published: boolean }[]
```

Here, `select` reads each field from the column of its name, whatever their order.
Give a column that can be `NULL` a [nullable type](./types#nullable-values), such as `t.text.nullable()`.

To get one row, add `take`: it rejects with `NotFoundError` without the row, unless you add `optional`, which gives `undefined` then, or `nullable`, which gives `null`.
`take` adds no `LIMIT` to the statement, so it rejects several rows.

kern-db checks the rows after the statement runs, so a statement that rejects in `take` or while decoding its rows has already made its change.
To undo the change with the error, run the statement in a [transaction](./transactions).

To get the values of a single column, pass its type to `pluck`, or to `get` for one value:

```ts
const total = await database.query`SELECT count(*) FROM form`.get(t.integer)
// total: number
```

## `catch` and `finally`

A query has `catch` and `finally` of a Promise, which run the statement as `await` does:

```ts
const updatedCount = await database.query`UPDATE form SET published = true WHERE id = ${formId}`
  .catch(handleError)
  .finally(cleanup)
```

This chain runs the statement once, because `finally` is called on the Promise that `catch` returns.
A statement that PostgreSQL rejects aborts its transaction also when `catch` handles the error; see [Errors](./errors).

A query is not a Promise: building it runs nothing, and each `await` and each call of `then`, `catch`, or `finally` of the query itself runs the statement again.
To pass a query where a `Promise` is required, call its `then()`, which runs the statement and returns the Promise of its result.

## Comments

To find a statement in PostgreSQL, such as in `pg_stat_activity` or in the log of slow statements, label it with `comment`, which starts its SQL with the label in a comment:

```ts
const total = await database.query`SELECT count(*) FROM form`.comment("forms:count").get(t.integer)
// SQL: /* forms:count */ SELECT count(*) FROM form
```

Pass a label from your code to `comment`: interpolated into the template, it would become a parameter.
A later `comment` replaces the label, and `comment(null)` removes it.

## Prepared statements

To save PostgreSQL the parsing and planning of a statement that runs often with other values, such as the poll of a worker, mark it with `prepare`:

```ts
const nextJobId = await database.query`
  SELECT id FROM job WHERE queue = ${queue} AND run_at <= now() ORDER BY run_at LIMIT 1
`
  .comment("jobs:next")
  .prepare()
  .get(t.integer)
  .optional()
```

The [postgres.js driver](./drivers#prepared-statements) prepares the statement on a connection the first time it runs there, and the later runs of its SQL text on that connection reuse it.
The other drivers run it unprepared, with the same results.

After five runs of a prepared statement, PostgreSQL may switch to a generic plan, made without the values of the parameters, when it does not expect that plan to cost more.
Prepare only a statement whose generic plan is good, which [`explainStatement`](./testing#plans-of-statements) shows with `plan: "generic"`.

Each SQL text is prepared on its own, so prepare a statement whose text stays the same from one run to the next, with its values as parameters.

In a transaction that changed the types of the columns that a prepared statement returns, such as by `ALTER TABLE`, PostgreSQL rejects the statement with a [`QueryError`](./errors); outside a transaction, the driver prepares it again.

The queries that you derive from a prepared query keep `prepare`, and `prepare(false)` runs the statement unprepared.

## SQL fragments

To build a part of a statement separately, such as the condition of an optional filter, write it with the `sql` template and interpolate it into the statement:

```ts
import { sql } from "kern-db"

const filter = published === undefined ? sql`true` : sql`published = ${published}`

const forms = await database.query`SELECT id, name FROM form WHERE ${filter}`.select({
  id: t.uuid,
  name: t.text,
})
```

A fragment stays SQL, and the values interpolated into it become parameters of the statement.
Interpolate a fragment into as many statements and other fragments as you need.

### Lists

To build a list whose length is known only at runtime, such as the rows of a multi-row `VALUES`, pass its items to `joinSql`, which joins them with commas:

```ts
import { joinSql, sql } from "kern-db"

await database.query`
  INSERT INTO form (id, name)
  VALUES ${joinSql(forms.map(form => sql`(${form.id}, ${form.name})`))}
`
```

An item that is not a fragment becomes a parameter, as when you interpolate it into `sql`:

```ts
const forms = await database.query`
  SELECT id, name FROM form WHERE id IN (${joinSql(formIds)})
`.select({
  id: t.uuid,
  name: t.text,
})
```

To join with another separator, pass it as a fragment, such as ``joinSql(conditions, sql` AND `)``.

When there are no rows to insert, skip the statement: `joinSql` throws for an empty array, since PostgreSQL rejects an empty list in most places, such as `VALUES` and `IN`.
To compare with a list of IDs that may be empty, pass it as one [array](#json-and-arrays) instead, such as `id = ANY(${param(t.array(t.uuid), formIds)})`.

## Names known at runtime

To name a table, a column, or another object known only at runtime, such as in a loop over tables, interpolate `identifier` with its name:

```ts
import { identifier } from "kern-db"

await database.query`UPDATE form SET ${identifier(column)} = ${value}`
```

`identifier` does not add a PostgreSQL schema to the name.
To name an object in a schema, pass the schema before the name:

```ts
await database.query`ANALYZE ${identifier(schemaName, tableName)}`
```

## Values in statements without parameters

PostgreSQL takes a parameter for a value of a query, such as `SELECT`, `INSERT`, or `UPDATE`, and rejects one in statements such as `ALTER`, `COMMENT`, and `SET`, also where they read a value, such as the default of a column, the bound of a partition, the next value of a sequence, or the value of a setting.
To write a value into such a statement, interpolate `literal` with it:

```ts
import { identifier, literal } from "kern-db"

await database.query`ALTER TABLE ${identifier(tableName)} ALTER COLUMN id RESTART WITH ${literal(nextId)}`
// SQL: ALTER TABLE "job" ALTER COLUMN id RESTART WITH 1001
```

`literal` writes a string in quotes of its own, which no character of the string ends, so it is safe for any value, also one of a user:

```ts
await database.query`COMMENT ON TABLE form IS ${literal(description)}`
// SQL: COMMENT ON TABLE form IS 'Forms of the team; it''s public'
```

Interpolate it in place of the value, without quotes around it: inside a quoted string, a dollar-quoted string, such as the body of a function, or a comment, a value can end what surrounds it.

It takes the values that a statement takes as parameters: a string, a number, a bigint, a Boolean, `null`, a `Date`, and a `Uint8Array`.
In an expression, put a number in parentheses, such as `(${literal(delta)})::numeric`: a negative one starts with its minus.
PostgreSQL types the literal of a string, a `Date`, or a `Uint8Array` by its place, as it types a parameter.
To write JSON, pass its text and cast it in the statement, such as `${literal(JSON.stringify(settings))}::jsonb`.

Where PostgreSQL takes a parameter, interpolate the value itself, so that the SQL of the statement is the same for every value.

## SQL text known at runtime

To choose a part of the SQL at runtime among a few, such as the direction of a sort, write each as a fragment:

```ts
const direction = descending ? sql`DESC` : sql`ASC`

const forms = await database.query`SELECT id, name FROM form ORDER BY name ${direction}`.select({
  id: t.uuid,
  name: t.text,
})
```

To interpolate SQL that your code computes as a string, such as a type with its modifiers, pass it to `unsafeSql`:

```ts
import { identifier, unsafeSql } from "kern-db"

await database.query`ALTER TABLE form ALTER COLUMN ${identifier(column)} TYPE ${unsafeSql(columnType)}`
// SQL: ALTER TABLE form ALTER COLUMN "score" TYPE numeric(10, 2)
```

::: danger SQL injection
`unsafeSql` neither quotes nor checks its text, which runs as SQL.
Never pass it input of a user, or text built from such input: interpolate a value itself or with `literal`, and a name with `identifier`.
:::

## JSON and arrays

To pass JSON or an array, interpolate `param` with its type:

```ts
import { param } from "kern-db"
import * as t from "kern-db/types"

await database.query`UPDATE form SET tags = ${param(t.array(t.text), tags)} WHERE id = ${formId}`
```

## Types of values

PostgreSQL types each interpolated value by its place in the statement, such as by the column that it is compared with or assigned to, so most values need no type.
In a plain `SELECT ${value}`, a value without a type is `text`.
In other places that do not tell the type, such as `${value} IS NULL` or an argument of `jsonb_build_object`, PostgreSQL rejects the statement with an error such as `could not determine data type of parameter $1`.
Give such a value its type with `param`:

```ts
const forms = await database.query`
  SELECT id, name FROM form
  WHERE ${param(t.text.nullable(), search)} IS NULL OR name ILIKE ${search}
`.select({
  id: t.uuid,
  name: t.text,
})
```

`param` casts the value to the type and encodes it as the type does.
A cast written in the statement, such as `${search}::text`, also types a value that needs no encoding.

To pass a value once and read it in several places, create its `param` once and interpolate it at each place:

```ts
const now = param(t.timestamptz, new Date())
await database.query`
  UPDATE job SET locked_at = ${now}, lease_until = ${now} + interval '1 minute'
  WHERE job.run_at <= ${now}
`
```

The statement binds one parameter wherever it interpolates the same `param`, also through a fragment that it interpolates several times: `locked_at = ($1::timestamptz)`, `lease_until = ($1::timestamptz) + interval '1 minute'`, and `job.run_at <= ($1::timestamptz)`.
So an expression whose values are all such `param`s, such as a key of `GROUP BY` that the select list repeats, is equal at each place, as PostgreSQL requires.
Each call of `param` is a parameter of its own, also with the same value, and so is each occurrence of a value without `param`, which PostgreSQL types by its place.

## Statements on a connection or a driver

To run a statement on something other than the database, such as a [driver](./drivers), a connection that your code holds, or an object that wraps one to time or record its statements, pass it to `queryOn` and write the statement as the template that it returns:

```ts
import type { StatementExecutor } from "kern-db"
import { queryOn } from "kern-db"

function countPendingJobs(executor: StatementExecutor) {
  return queryOn(executor)`SELECT count(*) FROM job WHERE state = ${"pending"}`.get(t.integer)
}

const connection = await driver.acquire()
try {
  const pending = await countPendingJobs(connection)
  // pending: number
} finally {
  await connection.release()
}
```

The template is that of `database.query`, with the same values, fragments, and results.
To keep the template in a field or take it as a parameter, type it as `SqlQueryTemplate` of `kern-db`.
`queryOn` takes any object with the `execute` method of a connection, a `StatementExecutor`, and the statement runs when you await the query:

```ts
let sentAt = 0
const timed: StatementExecutor = {
  execute(statement) {
    sentAt = performance.now()
    return driver.execute(statement)
  },
}

const pending = await countPendingJobs(timed)
```

The statement runs where `execute` of the object runs it:

- A driver runs it on any connection of its pool.
- A connection runs it on itself, in the transaction that is open on it, if any.
- An object of your own runs it wherever its `execute` passes it: `timed` above passes it to the driver, so it runs on the pool.
- A database runs it in the current [transaction](./transactions) or [session](./sessions), as `database.query` does, so a function that takes a `StatementExecutor` serves all of them.

A statement is part of a transaction of a database only when it runs on the connection of that transaction, where the database runs its own statements.
What it writes on another connection, such as of the pool of a driver or one that your code acquired, stays when that transaction rolls back, such as the transaction of the [test helpers](./testing).

## Scripts

To run several statements at once, such as the SQL of a migration file, pass them to `database.script`:

```ts
import { readFile } from "node:fs/promises"

await database.script(await readFile("migrations/001-forms.sql", "utf8"))
```

A script has no parameters, so interpolate into its template only fragments without them, such as names from `identifier` and values from [`literal`](#values-in-statements-without-parameters):

```ts
await database.script`
  CREATE SCHEMA ${identifier(schemaName)};
  COMMENT ON SCHEMA ${identifier(schemaName)} IS ${literal(description)};
`
```

The script runs in the current transaction; outside one, PostgreSQL applies all its statements or none.
Leave transactions to kern-db: do not write `BEGIN`, `COMMIT`, or `ROLLBACK` in a script.

## Building SQL text

To build SQL text to run later, such as a step of a migration, write it with the `sqlText` tag, which returns the text as a string:

```ts
import { identifier, literal, sqlText } from "kern-db"

const up = sqlText`COMMENT ON TABLE ${identifier(schemaName, tableName)} IS ${literal(comment)}`
// COMMENT ON TABLE "app"."form" IS 'Forms of the team'
```

Interpolate into its template only fragments without parameters, such as names from `identifier` and values from [`literal`](#values-in-statements-without-parameters): `sqlText` throws when it renders a parameter, also one nested in `sql` or `joinSql`.
It keeps `$1` in the text of the template, such as in the body of a function, rather than taking it for a parameter.

To render a fragment that you already have, pass it to `sqlText`, such as a qualified name that a function of PostgreSQL reads from text:

```ts
const table = identifier(schemaName, tableName)

const exists = await database.query`SELECT to_regclass(${sqlText(table)}) IS NOT NULL`.get(
  t.boolean,
)
```

The name goes to `to_regclass` as a text parameter, quoted as in a statement, so that a name with a dot or a quote finds its table.
