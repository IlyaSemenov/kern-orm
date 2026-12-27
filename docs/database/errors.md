# Errors

To handle a statement that PostgreSQL rejects, such as an insert of a field with a negative position, check its [condition](https://www.postgresql.org/docs/current/errcodes-appendix.html) with `isQueryError` and compare the name of the violated constraint, if any:

```ts
import { isQueryError } from "kern-db"

try {
  await database.query`
    INSERT INTO form_field (form_id, position, label) VALUES (${formId}, ${position}, ${"Name"})
  `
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

A rejected statement aborts its transaction: to continue the transaction after it, run the statement in a [nested transaction](./transactions#nested-transactions).

## Unique violations

To handle a statement that violates a unique constraint, such as an insert of a form whose name is taken, check its error with `isUniqueViolation`, which takes the name of the constraint:

```ts
import { isUniqueViolation } from "kern-db"

try {
  await database.query`INSERT INTO form (name, published) VALUES (${name}, false)`
} catch (error) {
  if (isUniqueViolation(error, "form_name_key")) {
    throw new Error(`A form named ${name} already exists`)
  }
  throw error
}
```

Pass the name of a unique index that is not a constraint the same way; without a name, `isUniqueViolation` matches a violation of any unique constraint or index.

To insert a record only when it does not exist yet, or to update the existing one, use `ON CONFLICT` in the statement instead.

## Foreign key violations

To handle a statement that violates a foreign key, such as an insert of a field into a form that does not exist, check its error with `isForeignKeyViolation`, which takes the name of the constraint:

```ts
import { isForeignKeyViolation } from "kern-db"

try {
  await database.query`
    INSERT INTO form_field (form_id, position, label) VALUES (${formId}, 1, ${"Name"})
  `
} catch (error) {
  if (isForeignKeyViolation(error, "form_field_form_id_fkey")) {
    throw new Error("The form does not exist")
  }
  throw error
}
```

Use the same check when deleting a form that still has submissions:

```ts
try {
  await database.query`DELETE FROM form WHERE id = ${formId}`
} catch (error) {
  if (isForeignKeyViolation(error, "submission_form_id_fkey")) {
    throw new Error("The form has submissions")
  }
  throw error
}
```

Without a name, `isForeignKeyViolation` matches a violation of any foreign key.

Prefer `isForeignKeyViolation` to `isQueryError(error, "foreign_key_violation")`.
PostgreSQL 18 and later report `restrict_violation` when `ON DELETE RESTRICT` prevents a delete, and `isForeignKeyViolation` matches both conditions.

## Lost connections

A statement rejects with `ConnectionError` when its connection fails, such as when the server restarts or the network breaks, or when the client gives up waiting for the result.
Whether PostgreSQL ran the statement is unknown then, so retry only a change that can run twice, such as an insert with `ON CONFLICT DO NOTHING`.
When `unsent` of the error is `true`, such as when no connection could be opened, the statement was not sent, and you can run it again whatever it changes.

```ts
import { ConnectionError } from "kern-db"

const publishForm = () => database.query`UPDATE form SET published = true WHERE id = ${formId}`

try {
  await publishForm()
} catch (error) {
  if (error instanceof ConnectionError) {
    // Setting the same value again does no harm.
    await publishForm()
  } else {
    throw error
  }
}
```

When the connection of a transaction fails, `database.transaction` rejects with `TransactionConnectionError`, a `ConnectionError` whose `phase` tells whether the transaction may have been committed:

- `begin`: the transaction did not start, and its callback did not run;
- `transaction`: the transaction was rolled back, also when the callback caught the error of its statement;
- `commit`: the connection failed during `COMMIT`, so the transaction may have been committed.

To retry such a transaction, run it again unless the phase is `commit`, where only a transaction that can run twice may run again:

```ts
import { TransactionConnectionError } from "kern-db"
import * as t from "kern-db/types"

const createSurvey = () =>
  database.transaction(async () => {
    const formId = await database.query`
      INSERT INTO form (name, published) VALUES (${"Survey"}, false) RETURNING id
    `.get(t.uuid)
    await database.query`
      INSERT INTO form_field (form_id, position, label) VALUES (${formId}, 1, ${"Name"})
    `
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

Retry the outermost transaction: a nested transaction rejects with the errors of its statements, while its enclosing transaction rolls back and rejects with `TransactionConnectionError`.
The error that the transaction rejects with otherwise, such as the error of its callback, is the `cause` of `TransactionConnectionError`.
A [transaction of another library](./interop#transactions-of-another-library) is ended by that library rather than by the database, so `database.externalTransaction` adds no `TransactionConnectionError` to the `ConnectionError` of a statement.
Run the transaction of that library again only once the library rolled it back, or when its changes can run twice.

To tell whether the outcome of a failed statement or transaction is unknown because its connection failed, call `isOutcomeUnknown` with its error.
It returns `true` after a `ConnectionError` outside a transaction, and after a `TransactionConnectionError` of phase `commit`.
It returns `false` after a `ConnectionError` whose `unsent` is `true`.
`false` does not mean that the operation applied nothing: a statement that ran may still reject, such as when its result fails to decode.
Pass it the error of the outermost transaction rather than one that its callback caught: a transaction of `database.transaction` rolls back after such an error anyway.

## Other errors

Besides `QueryError` and the errors of [lost connections](#lost-connections), statements and transactions reject with these errors:

- `NotFoundError` when a statement requires one row and returns none; see [Rows](./sql#rows).
- A plain `Error` when a statement with `take` or `get` returns or changes several rows.
- `ResultDecodeError` when a statement omits a [selected column](./sql#rows), or a value fails to decode, such as when a [`transform`](./types#deriving-types) of its type throws; the error of the decoder is its `cause`.
- `SuppressedError` from `database.transaction` when its rollback fails after an error, keeping the original error in its `suppressed` chain; when the outermost transaction loses its connection during that rollback, its [`TransactionConnectionError`](#lost-connections) has the `SuppressedError` as its `cause`.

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

To log the errors of the callbacks that [`database.afterCommit`](./transactions#running-code-after-the-commit) runs, pass `onAfterCommitError` to `createDatabase`:

```ts
export const database = createDatabase({
  driver: postgresJsDriver(postgres(process.env.DATABASE_URL!)),
  onAfterCommitError: error => logger.error(error),
})
```

Such an error does not reject `database.transaction`, whose changes are committed, and the later callbacks still run.
Without `onAfterCommitError`, the error goes to `console.error`.
