# @kern-orm/knex-interop

## 0.3.0

### Minor Changes

- 3c8a1cf: Support the `readOnly` option of `knex.transaction()`, and require `kern-db` 1.1.0 or later.

## 0.2.1

### Patch Changes

- 2602ad1: Fix a `ConnectionError` on postgres.js when a binding serializes to `undefined` through `toJSON()` and should be sent as SQL `NULL`.

## 0.2.0

### Minor Changes

- 20f920a: Require `kern-db` ^1.0.0.

### Patch Changes

- Updated dependencies: kern-db@1.0.0

## 0.1.2

### Patch Changes

- Updated dependencies: kern-db@0.27.0

## 0.1.1

### Patch Changes

- Updated dependencies: kern-db@0.26.0

## 0.1.0

### Minor Changes

- 48af6b2: Add `createKnexInterop`, which runs the queries and transactions of Knex and Objection.js on a kern-db `Database`, in the same transactions as the queries of kern-orm.

### Patch Changes

- Updated dependencies: kern-db@0.25.0
