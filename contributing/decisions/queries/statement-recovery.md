# Statement recovery on bound queries

A bound query of every class has one method, `recover`, which takes a check of the error of its statement and a callback that gives the result instead; in a transaction, it runs the statement in a savepoint, so that the transaction continues:

```ts
// Chosen: one method of every bound query, with a check
await db.form
  .insert({ name, published: false })
  .get("id")
  .recover(isUniqueViolation, () => null)

// Alternative: a method of each condition
await db.form
  .insert({ name, published: false })
  .get("id")
  .catchUniqueViolation(() => null)
```

A type predicate, such as `isUniqueViolation` itself or a function that calls `isQueryError`, narrows the error of the callback, so the check costs a short argument and no member of its own.
The nested transaction holds only the statement, so that an error of decoding the result, such as of `transform`, keeps the changes of the statement, as when the query is awaited.

In the [type benchmarks](../../../benchmarks/types/queries.bench.ts), the member adds 22 to 40 instantiations, 1.8% to 4.8%, to each of five queries of helpers, and 91, 3.4%, to the [first unbound query](../../../benchmarks/types/first-use.bench.ts).

## A method of each condition

A method of each condition, such as `catchUniqueViolation`, takes no check, which makes its call shorter.
Each condition adds a member to every class of query that it applies to, with its types, documentation, and tests, while a predicate is a function that costs nothing to queries that do not use it; and a query needs the method of a condition that the library did not foresee, such as `lock_not_available` of a select with `noWait`.

## A savepoint in `catch`

In a transaction, `catch` of a query could run its statement in a savepoint, as [Orchid ORM does](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/error-handling.md#catchuniqueerror), which needs no new method.
Then whether the transaction continues depends on how code attaches its handler: `query.catch(handler)` would continue it, and `Promise.resolve(query).catch(handler)`, or a `catch` around `await query`, would not.
It would also add a savepoint, and its two roundtrips, to every `catch`, also to one that does not continue the transaction.

## A nested transaction and `catch` written by users

A nested transaction around a query and a `catch` of its error need nothing from the library and can also hold several queries, or roll back the changes of a query whose result fails to decode.
For one statement, code must check whether a transaction is running, so as not to start a transaction outside one, and filter and rethrow the errors at each call.
