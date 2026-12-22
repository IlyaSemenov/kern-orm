# Events of statements at the boundary of the driver

An application whose queries come from several libraries on one `Database`, such as kern-orm and Orchid ORM, logs every statement with its parameters, duration, and outcome in development.
`onStatement` of `createDatabase` receives an event of each statement, from a wrapper of the driver and its connections that the database creates only for `onStatement` or `log: true`, which writes the events to the console.

## Where statements are observed

The boundary of the driver is the only place that every statement passes: queries, scripts, sessions, locks, settings, transaction control, and the savepoints of the test helpers.
A statement added to the coordinator later has its event without further code, and a database without a handler runs the same code as if events did not exist.
The wrapper knows neither the level of a transaction nor why a statement is sent, and it does not see a statement that the coordinator rejects.

Events of the coordinator could carry the depth of a transaction or an identifier of it, and the statements that it rejects.
It sends statements from several modules, for levels, settings, locks, sessions, and test helpers, each of which would report its own, and a missing report would go unnoticed.
A check for a handler would also run for every statement.

Wrapping `execute` of the `Database` in the application, which `database.query` calls, needs no option, but it misses scripts, transaction control, locks, and settings.

Reconsider the coordinator when handlers need the transaction of a statement, such as for tracing; the wrapper of a reserved connection could also number its connection.

## Statements of transactions

The events include `BEGIN`, `COMMIT`, `ROLLBACK`, and the statements of savepoints, since their time and failures matter in a log, such as a `COMMIT` that waits or fails, and mark them with the kind `transaction`, so that a handler skips them without parsing SQL.
The coordinator creates them as instances of a class that the wrapper checks.
A field of `SqlStatement` would put the mark in a public contract that drivers and query builders would have to consider, and comparing the text would also mark a statement of the application, such as `SAVEPOINT` of its own.

## Parameters

A driver may send values that a query builder keeps in a field of its own, such as those of [Orchid ORM](orchid-values.md), so the driver tells them by an optional `getNativeParameters`.
A required method would break every custom driver for what only a driver of such values needs, while a driver that reads such values and omits the method gives events without them.
An option of the Orchid adapter that maps its events would repeat what the driver knows, and only for one builder.

## Log in the console

`log: true` writes the events to the console in a format of `kern-db`, since the common case is to see the queries at once while debugging, as with `log: true` of Orchid ORM.
With `onStatement` alone, every application would first write and format a handler.
The format is documented as free to change, and the option takes only a boolean: another format, logger, or filter is a task for `onStatement`.
It writes the parameters, so an application that leaves it on in production logs personal data; the documentation warns of it.

Exporting the handler, as in `onStatement: logStatement`, would need no second option, but users must find and import it, while an editor completes `log`.
One option `log` that takes `true` or a function would keep the API smaller, but would not run the console log beside a handler, such as of metrics, whose purpose the name `log` does not fit either.

## Failures of the handler

The error of a handler goes to `console.error`, as the error of `onReleaseError` does.
Rejecting the statement with it, as Kysely does with the error of its logger, would report a statement that PostgreSQL ran as failed and roll back its transaction.
Passing it to `onReleaseError` would mix two failures in a handler that is named after one.
