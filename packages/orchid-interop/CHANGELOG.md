# @kern-orm/orchid-interop

## 0.8.0

### Minor Changes

- 3c8a1cf: Support the `readOnly` and `deferrable` options of `orchid.$transaction()`, and require `kern-db` 1.1.0 or later.

## 0.7.0

### Minor Changes

- 6abd370: Require the `codecs` option in `createOrchidInterop()`: pass `postgresJsCodecs()` of `@kern-orm/orchid-interop/codecs/postgres-js` if the application used `orchid-orm/postgres-js`, or `nodePostgresCodecs()` of `@kern-orm/orchid-interop/codecs/node-postgres` if it used `orchid-orm/node-postgres`.
  With `nodePostgresCodecs()`, JSON text passed to a `json` or `jsonb` parameter in SQL text is no longer encoded twice.

## 0.6.0

### Minor Changes

- c2285a0: Require Orchid ORM 1.79.3 or later, where `$transaction` rejects when PostgreSQL did not commit, such as after a failed statement in `runInOrchidTransaction`, and concurrent queries keep the schemas of their own `$withOptions`.
- f1ca8d2: Support `db.$afterCommit()` and `database.afterCommit()` in `runInOrchidTransaction`: the callbacks run once the outermost transaction of Orchid ORM commits.
- 81901b5: Support the after-commit hooks of Orchid ORM in `createOrchidInterop`: `orchid.$afterCommit()` and hooks of tables and queries such as `afterCreateCommit`.
- 4e4c5b7: Support several Orchid ORM instances over one pool: `createOrchidInterop()` returns `createOrchid(tables, options)` instead of `orchid` and takes neither the tables nor the `orchid` options.
  Close `database` instead of the Orchid instance, whose `$close()` rejects.

## 0.5.0

### Minor Changes

- 20f920a: Require `kern-db` ^1.0.0.
- 6486bfe: Add `connectToDatabase` to the result of `createOrchidInterop()`, to pass as `connect` to `wrapTestWithCommits`, which fixes two problems of Orchid queries in tests that commit: queries with parameters rejected, and arrays of enums came as text.

### Patch Changes

- Updated dependencies: kern-db@1.0.0

## 0.4.1

### Patch Changes

- Updated dependencies: kern-db@0.27.0

## 0.4.0

### Minor Changes

- e5948a5: Require postgres.js 4.4.0 or later.

### Patch Changes

- 178efe1: Fix a memory leak on Node.js when `runInOrchidTransaction()` is called repeatedly without a database.
- Updated dependencies: kern-db@0.26.0

## 0.3.1

### Patch Changes

- Updated dependencies: kern-db@0.25.0

## 0.3.0

### Minor Changes

- 411054e: Add `log: true` to a database to print its statements to the console with their parameters and duration, and `onStatement` to pass them to a logger of your own.

### Patch Changes

- Updated dependencies: kern-db@0.24.0

## 0.2.6

### Patch Changes

- Updated dependencies: kern-db@0.23.0

## 0.2.5

### Patch Changes

- Updated dependencies: kern-db@0.22.0

## 0.2.4

### Patch Changes

- Updated dependencies: kern-db@0.21.0

## 0.2.3

### Patch Changes

- Updated dependencies: kern-db@0.20.0

## 0.2.2

### Patch Changes

- Updated dependencies: kern-db@0.19.0

## 0.2.1

### Patch Changes

- Updated dependencies: kern-db@0.18.0

## 0.2.0

### Minor Changes

- 388adcf: Add `runInExternalTransaction()` of kern-db, which runs a callback with a database of a transaction that another library started, and let `runInOrchidTransaction()` pass such a database to its callback when called without one.

## 0.1.8

### Patch Changes

- Updated dependencies: kern-db@0.16.0

## 0.1.7

### Patch Changes

- Updated dependencies: kern-db@0.15.0

## 0.1.6

### Patch Changes

- Updated dependencies: kern-db@0.14.0

## 0.1.5

### Patch Changes

- Updated dependencies: kern-db@0.13.0

## 0.1.4

### Patch Changes

- Updated dependencies: kern-db@0.12.0

## 0.1.3

### Patch Changes

- Updated dependencies: kern-db@0.11.0

## 0.1.2

### Patch Changes

- Updated dependencies: kern-db@0.10.0

## 0.1.1

### Patch Changes

- Updated dependencies: kern-db@0.9.0

## 0.1.0

### Minor Changes

- 4f3196d: Allow the callbacks of transactions, sessions, test helpers, and `runInOrchidTransaction()` to return a query directly without `async`, such as `db.$transaction(() => db.post.insert(values))`.
- d2c66f2: Add an experimental adapter that runs Orchid ORM and kern-orm queries on one connection pool and in the same transactions.

### Patch Changes

- Updated dependencies: kern-db@0.8.0
