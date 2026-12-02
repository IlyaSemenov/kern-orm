# Prepared statements as a hint of a statement

`prepare` of a query marks its statement with `prepare: true` of `SqlStatement`, which lets a driver run it as a prepared statement of its connection:

```ts
await database.query`SELECT ... FROM job WHERE queue = ${queue}`.comment("claim:peek").prepare()
```

A driver that does not prepare statements, such as of Bun SQL, runs the statement unprepared, and a client configured not to prepare, such as postgres.js with `prepare: false`, decides for every statement of the application.

## A hint rather than an error

A driver could reject a marked statement that it cannot prepare.
The application would learn that the mark has no effect, such as when the statements were measured with postgres.js and run with Bun SQL in production.

Code shared by applications of several drivers, such as a job queue of kern-db, marks the statements that it runs often without knowing the driver of each application, and would have to ask the driver or catch the error instead.
A prepared statement gives the results and errors of an unprepared one, apart from a transaction that changed the types of its result columns, so running it unprepared changes only its speed.

## Statements marked one by one

Preparing every statement, as postgres.js does by default for its tagged templates and Bun SQL for every statement of its client, would spare the mark.

PostgreSQL may switch a prepared statement to a generic plan after five executions, and the generic plan of some statements is much slower than their custom plans, such as of a statement that claims jobs, whose generic plan scans the table sequentially.
`plan_cache_mode` applies to a session, a transaction, or a function, not to one statement, so a statement of a bad generic plan stays fast only unprepared.
A text built from varying fragments, such as `IN` of lists of varying length, also gives a prepared statement on each connection for each of its forms.

## Turning preparing off in the client

An option of `createDatabase` could turn preparing off for every driver, such as for a pooler that keeps no prepared statements between transactions.
The pooler stands between the client and the server, so its limits are those of the client, which postgres.js already configures with `prepare: false`; a second option in kern-db would be another place to look for the same setting.

## Statements prepared again by the client

A driver that prepares statements must prepare a statement again when PostgreSQL no longer has it, such as after `DEALLOCATE ALL`, or rejects its cached plan because the types of its result columns changed, and run it again when PostgreSQL rejected it before running it outside a transaction.
postgres.js does all of it and bounds the prepared statements of each connection, so its driver passes the mark as `prepare: true` of `unsafe`.
node-postgres keeps the names of its prepared statements without a bound and neither prepares again nor retries, so its driver runs every statement unprepared until it can do that by itself.
