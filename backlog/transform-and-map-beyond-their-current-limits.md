# `transform` and `map` beyond their current limits

[`transform` and `map`](../contributing/architecture/queries/results.md#converting-results) leave out what no use has needed yet:

- A query of `$select` and a query of SQL text have no such methods, such as to define one unbound `$select` that gives a converted value; a bound one can convert its result after `await`.
- The callback of `orderBy` after `map` has no selected fields, and could read those that `map` receives, which the state would need to keep.
- `where`, `orderBy`, `limit`, and `offset` could apply after `transform` where they keep what its callback receives, such as on a query whose row no relation guarantees.
- Two helpers that each call `select` and `map` cannot apply to one query, such as `db.form.use(withSlug).use(withFieldCount)`, so helpers of a package that add computed fields do not combine:
  - `select` after `map` fails in types and at runtime, and a helper that calls only `map` fails after another `map` only in types.
  - The callback of the second helper would need the fields that it selects beside the result of the first one, whose `map` may remove or replace a field of the same key.
  - Such calls are rejected now, so a minor version of 1.x can accept them.
- Types accept `map` without `select` in a helper, which [`use` of a mutation](../contributing/architecture/mutations.md#helpers) rejects at runtime on a mutation without earlier selected fields, since the state does not keep the fields before `map`.
