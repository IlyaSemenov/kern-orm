# Unions of queries of `find` and `findBy` by different keys

The state of a query of `find` and `findBy` has the columns of its key, which [`upsert`](../contributing/architecture/mutations.md#upserts) reads, so a union of queries by different keys, such as `flag ? db.user.findBy({ email }) : db.user.find(id)`, is a union of different states, which rejects the methods that change the state, such as `select` and `get` ([decision](../contributing/decisions/queries/state-changing-methods-on-unions.md)).

- A type parameter of `SelectQuery` for the key, apart from the state, would take such a union: the methods that change the state would take a query of any key and return one without a key.
  It changes the `this` parameter or the result of nearly every method of a query; measure the cost with `bench:types`.
- Parts of the keys that are assignable to each other take such a union too, but type the values of `upsert` by another key ([decision](../contributing/decisions/mutations/upsert-types.md)).
- Declarations of queries that an earlier version emitted must keep working: a last type parameter whose default reads the key from the state, with `FoundKey` kept in the state, did so in a prototype for `find`, `findBy`, and a singleton table.
  The prototype did not change the methods, and did not measure the cost of the types.
- `upsert` of a union must take only values that every branch takes.
  A branch requires the required columns outside its key and rejects those of its key, also at runtime, so the branches of `flag ? db.user.find(id) : db.user.findBy({ tenantId, id })` have no common values when `tenantId` is required: the first requires it, and the second rejects it.
  If the types cannot check the values against every branch, `upsert` keeps rejecting such a union.
