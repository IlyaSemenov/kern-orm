# Errors

To handle a statement that PostgreSQL rejects, such as an insert of a field with a negative position, check its [condition](https://www.postgresql.org/docs/current/errcodes-appendix.html) with `isQueryError` and compare the name of the violated constraint, if any:

```ts
import { isQueryError } from "kern-orm"

try {
  await db.field.insert({ formId, position, label: "Name" })
} catch (error) {
  if (isQueryError(error, "check_violation") && error.constraint === "form_field_position_check") {
    throw new Error("The position must not be negative")
  }
  throw error
}
```

The condition of a class, such as `integrity_constraint_violation`, matches every condition of the class, as in `EXCEPTION WHEN` of PL/pgSQL.

Such an error is a `QueryError`.
To check a [SQLSTATE](https://www.postgresql.org/docs/current/errcodes-appendix.html) of your own, such as of `RAISE ... USING ERRCODE` in a function, compare `code` of `QueryError`: `error instanceof QueryError && error.code === "U0001"`.
The error of your PostgreSQL client is the `cause` of `QueryError`, with the other fields of the error, such as `detail`.

## Continuing a transaction after an error

A statement that PostgreSQL rejects aborts its transaction: the queries after it fail too, even when your code catches its error.
To handle an error of one query and continue the transaction, call `recover` of the query with a check of the error and a callback that gives the result instead, such as `null` when another transaction holds a lock of the row:

```ts
import { isQueryError } from "kern-orm"

await db.$transaction(async () => {
  const form = await db.form
    .find(formId)
    .select("id", "published")
    .forUpdate({ noWait: true })
    .recover(
      error => isQueryError(error, "lock_not_available"),
      () => null,
    )
  if (form !== null && !form.published) {
    await db.form.find(formId).update({ published: true })
  }
})
```

In a transaction, `recover` runs the query in a [nested transaction](./transactions#nested-transactions), which rolls back its statement when it fails, and calls the check and the callback after that, so that their queries and the queries after `recover` run in the transaction.
The transaction also continues after an error that the check does not accept, which `recover` rejects with, so that the code that catches it can go on.
Outside a transaction, the query runs as when awaited.
Wait for `recover` before starting another query of the transaction: the transaction rejects its queries while the nested transaction runs.
A statement of [`db.$query`](./queries/sql-statements) has no `recover`: to continue the transaction after its error, run it in a nested `$transaction` and catch the rejection of that `$transaction`.

The check returns a boolean and takes only a `QueryError` of the statement; a type predicate, such as `isUniqueViolation` or a function that returns `isQueryError` of the error, narrows the error that the callback takes.
The callback can also throw, or return a Promise or a query of `db`, whose result `recover` resolves to.
`recover` rejects without calling the check with:

- a `ConnectionError`;
- a serialization failure or a deadlock, `40001` or `40P01`, so that your code can run the transaction again from its start;
- an error of its savepoint;
- an error of the result, such as `NotFoundError` of `find` or an error of `transform`, which comes after the statement, so that its changes stay.

In a transaction, PostgreSQL checks a deferred constraint at the commit, so `$transaction` rather than `recover` rejects with its violation.

To roll back several queries together on an error, run them in a nested transaction and catch its error.

## Unique violations

To handle an insert or an update that violates a unique constraint or index, pass `isUniqueViolation` to `recover` as the check:

```ts
import { isUniqueViolation } from "kern-orm"

const formId = await db.form
  .insert({ name, published: false })
  .get("id")
  .recover(isUniqueViolation, () => {
    throw new Error("The form conflicts with an existing one")
  })
```

To handle a violation of one constraint or index, such as to report that the name of a form is taken, pass its name to `isUniqueViolation`:

```ts
const formId = await db.form
  .insert({ name, published: false })
  .get("id")
  .recover(
    error => isUniqueViolation(error, "form_name_key"),
    () => {
      throw new Error(`A form named ${name} already exists`)
    },
  )
```

To handle a unique violation of any query of a transaction, check the error of the transaction:

```ts
try {
  await db.$transaction(async () => {
    const formId = await db.form.insert({ name, published: false }).get("id")
    await db.field.insert({ formId, position: 1, label: "Name" })
  })
} catch (error) {
  if (isUniqueViolation(error, "form_name_key")) {
    throw new Error(`A form named ${name} already exists`)
  }
  throw error
}
```

To insert a record only when it does not exist yet, or to update the existing one, use [`onConflict`](./queries/mutations#records-that-already-exist) instead.

## Foreign key violations

To handle a query that violates a foreign key, such as an insert of a field into a form that does not exist, check its error with `isForeignKeyViolation`, which takes the name of the constraint:

```ts
import { isForeignKeyViolation } from "kern-orm"

await db.field.insert({ formId, position: 1, label: "Name" }).recover(
  error => isForeignKeyViolation(error, "form_field_form_id_fkey"),
  () => {
    throw new Error("The form does not exist")
  },
)
```

Use the same check when deleting a form that still has submissions:

```ts
await db.form
  .find(formId)
  .delete()
  .recover(
    error => isForeignKeyViolation(error, "submission_form_id_fkey"),
    () => {
      throw new Error("The form has submissions")
    },
  )
```

To handle a violation of any foreign key, pass `isForeignKeyViolation` itself to `recover`.

Prefer `isForeignKeyViolation` to `isQueryError(error, "foreign_key_violation")`.
PostgreSQL 18 and later report `restrict_violation` when `ON DELETE RESTRICT` prevents a delete, and `isForeignKeyViolation` matches both conditions.

## Lost connections

A query rejects with `ConnectionError` when its connection fails, such as when the server restarts or the network breaks, or when the client gives up waiting for the result.
Whether PostgreSQL ran the statement is unknown then, so retry only a change that can run twice, such as an insert with [`onConflict`](./queries/mutations#records-that-already-exist).
When `unsent` of the error is `true`, such as when no connection could be opened, the query was not sent, and you can run it again whatever it changes.

```ts
import { ConnectionError } from "kern-orm"

try {
  await db.form.find(formId).update({ published: true })
} catch (error) {
  if (error instanceof ConnectionError) {
    // Setting the same value again does no harm.
    await db.form.find(formId).update({ published: true })
  } else {
    throw error
  }
}
```

When the connection of a transaction fails, `$transaction` rejects with `TransactionConnectionError`, a `ConnectionError` whose `phase` tells whether the transaction may have been committed:

- `begin`: the transaction did not start, and its callback did not run;
- `transaction`: the transaction was rolled back, also when the callback caught the error of its query;
- `commit`: the connection failed during `COMMIT`, so the transaction may have been committed.

To retry such a transaction, run it again unless the phase is `commit`, where only a transaction that can run twice may run again:

```ts
import { TransactionConnectionError } from "kern-orm"

const createSurvey = () =>
  db.$transaction(async () => {
    const formId = await db.form.insert({ name: "Survey", published: false }).get("id")
    await db.field.insert({ formId, position: 1, label: "Name" })
  })

try {
  await createSurvey()
} catch (error) {
  // After a failure during COMMIT, the survey may exist already.
  if (error instanceof TransactionConnectionError && error.phase !== "commit") {
    await createSurvey()
  } else {
    throw error
  }
}
```

Retry the outermost transaction: a nested transaction rejects with the errors of its queries, while its enclosing transaction rolls back and rejects with `TransactionConnectionError`.
The error that the transaction rejects with otherwise, such as the error of its callback, is the `cause` of `TransactionConnectionError`.
A [transaction of another library](./interop#transactions-of-another-library) is ended by that library rather than by kern-orm, so `externalTransaction` adds no `TransactionConnectionError` to the `ConnectionError` of a query.
Run the transaction of that library again only once the library rolled it back, or when its changes can run twice.

To tell whether the outcome of a failed query or transaction is unknown because its connection failed, call `isOutcomeUnknown` with its error.
It returns `true` after a `ConnectionError` outside a transaction, and after a `TransactionConnectionError` of phase `commit`.
It returns `false` after a `ConnectionError` whose `unsent` is `true`.
`false` does not mean that the operation applied nothing: a query that ran may still reject, such as when its result fails to decode.
Pass it the error of the outermost transaction rather than one that its callback caught: a transaction of `$transaction` rolls back after such an error anyway.

## Other errors

Besides `QueryError` and the errors of [lost connections](#lost-connections), queries and transactions reject with these errors:

- `NotFoundError` when a query requires one row and finds none; see [One row](./queries/selecting#one-row).
- A plain `Error` when a query of one row returns or changes several, such as `find` by a key that the [database does not keep unique](./tables#keys) or a [SQL statement](./queries/sql-statements#rows) with `take`.
  A nested query of one row that finds several, such as a query of a relation `one`, rejects with a `QueryError` with the condition `cardinality_violation` instead.
- `RequiredRelationError` when a nested query expects a record that a [required relation](./queries/relations) guarantees and finds none.
- `ResultDecodeError` when a value of the result fails to decode, a [SQL statement](./queries/sql-statements#rows) omits a selected column, or a callback of [`map` or `transform`](./queries/selecting#results-converted-in-code) throws; the error of the decoder or the callback is its `cause`.
- `SuppressedError` from `$transaction` when its rollback fails after an error, keeping the original error in its `suppressed` chain; when the outermost transaction loses its connection during that rollback, its [`TransactionConnectionError`](#lost-connections) has the `SuppressedError` as its `cause`.

## Failures to release a connection

To log a failure to release the connection of a transaction or a session, including a failure to release the advisory locks or restore the search path of a session, pass `onReleaseError` to `createDatabase`:

```ts
export const database = createDatabase({
  driver: postgresJsDriver(postgres(process.env.DATABASE_URL!)),
  onReleaseError: error => logger.error(error),
})
```

Such a failure does not change the result or error of the transaction or session.
Without `onReleaseError`, the failure goes to `console.error`.

## Failures after the commit

To log the errors of the callbacks that [`$afterCommit`](./transactions#running-code-after-the-commit) runs, pass `onAfterCommitError` to `createDatabase`:

```ts
export const database = createDatabase({
  driver: postgresJsDriver(postgres(process.env.DATABASE_URL!)),
  onAfterCommitError: error => logger.error(error),
})
```

Such an error does not reject `$transaction`, whose changes are committed, and the later callbacks still run.
Without `onAfterCommitError`, the error goes to `console.error`.
