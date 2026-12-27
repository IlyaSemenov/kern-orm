# @kern-orm/reorder

## 0.5.0

### Minor Changes

- 20f920a: Require `kern-orm` ^1.0.0.

### Patch Changes

- Updated dependencies: kern-orm@1.0.0

## 0.4.1

### Patch Changes

- Updated dependencies: kern-orm@0.53.0

## 0.4.0

### Minor Changes

- b2f4278: Remove the type `ReorderQueryState`; use `RecordListQueryState` of `kern-orm`.

### Patch Changes

- c90321f: Fix `instanceof` being false for errors of another copy of the package in the application, such as `NotFoundError` or `MigrationError`.
- e8752cf: Fix types accepting `id`, `before`, `after`, and `group` that fit only one of the tables chosen by a condition.
- f6bf494: Support tables with soft delete, including lists of deleted records.
- Updated dependencies: kern-orm@0.52.0

## 0.3.5

### Patch Changes

- Updated dependencies: kern-orm@0.51.0

## 0.3.4

### Patch Changes

- Updated dependencies: kern-orm@0.50.0

## 0.3.3

### Patch Changes

- Updated dependencies: kern-orm@0.49.0

## 0.3.2

### Patch Changes

- Updated dependencies: kern-orm@0.48.0

## 0.3.1

### Patch Changes

- Updated dependencies: kern-orm@0.47.0

## 0.3.0

### Minor Changes

- 62da581: Pass `group` to `reorder` to move a record to another list within the query.

### Patch Changes

- Updated dependencies: kern-orm@0.46.0

## 0.2.5

### Patch Changes

- Updated dependencies: kern-orm@0.45.0

## 0.2.4

### Patch Changes

- Updated dependencies: kern-orm@0.44.0

## 0.2.3

### Patch Changes

- Updated dependencies: kern-orm@0.43.0

## 0.2.2

### Patch Changes

- Updated dependencies: kern-orm@0.42.0

## 0.2.1

### Patch Changes

- Updated dependencies: kern-orm@0.41.0

## 0.2.0

### Minor Changes

- 403cefd: Add `after` and `before` options to `reorder`, which move a record next to another record of the list instead of to an index, and reject with `NeighborNotFoundError` when that record is not in the list.

## 0.1.0

### Minor Changes

- 8090081: Add `@kern-orm/reorder`, whose `reorder` moves a record to a position among the records of a query, ordered by an integer column, such as after a drag and drop.
