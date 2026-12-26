# Errors of another copy recognized by `instanceof`

An application can load several copies of a package, such as when a library that it uses requires another version of `kern-orm`, and each copy has error classes of its own.
Every error class that a package exports, such as `QueryError` and `NotFoundError`, recognizes the errors of another copy in `instanceof`:

```ts
// Chosen: the classes recognize the errors of every copy
try {
  await db.form.insert({ name: "Survey" })
} catch (error) {
  if (error instanceof QueryError && error.code === "23505") {
    // ...
  }
}

// Alternative: predicates that check the brand
if (hasQueryErrorBrand(error) && error.code === "23505") {
  // ...
}
```

The classes extend `brandErrorClass` of [fehler](https://github.com/IlyaSemenov/fehler#readme), which marks their errors with a brand of `Symbol.for` and checks it in `instanceof`:

```ts
export class QueryError extends brandErrorClass(Error, "kern-db.QueryError") {}
```

`instanceof` of a subclass, such as of an application that subclasses `QueryError` for its own errors, checks the prototype chain, so that it is not true for every `QueryError`.

The alternatives:

- Predicates, such as `hasQueryErrorBrand(error)`, say what they check, and `instanceof` stays the ordinary check of the prototype chain.
  An application then has two checks of one class, and only the predicate is correct across copies, while `instanceof`, which tests, `assert.rejects(promise, QueryError)`, and `expect(promise).rejects.toThrow(QueryError)` use, passes with one copy and fails with two.
- Classes without a brand fail `instanceof` whenever the two copies differ, such as in an application that answers a `NotFoundError` of a library with 404.
- Brands in code of our own keep `kern-db` without runtime dependencies, but each class repeats a symbol, a call in its constructor, and `Symbol.hasInstance` with its types, and each package needs a copy of the shared part or an export of `kern-db` for it.

An error of another copy recognized by the brand still has the prototype of its own class, so a member that a later version adds to the class may be missing from it.
