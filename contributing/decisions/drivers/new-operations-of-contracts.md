# New operations of contracts as optional methods

Applications implement contracts of `kern-db`, such as `Driver`, `Connection`, `StatementExecutor`, and `ExternalConnection`.
A minor version of 1.x may need a new operation in them, such as streaming of results, while the implementations written for an earlier version must keep working, except for a [collision of names](#names-of-new-methods), and must never ignore the operation silently.

A new operation is an optional method of its own, and its caller checks for the method before it sends SQL:

```ts
// `stream` stands for any operation added after 1.0.
if (connection.stream === undefined) {
  throw new Error("The connection of the driver cannot stream results")
}
return connection.stream(statement)
```

- An operation that a caller asks for, such as a prepared statement or a lock timeout, rejects without the method, unless the other methods of the contract give all that it promises.
- A method may only improve what the package already does, such as `openSavepoint` of an `ExternalConnection`, by which the nested levels of an external transaction run in savepoints of its client.
  Without such a method, the package keeps its existing behavior and documented limits.
- A combination of operations, such as streaming with a lock timeout, needs a method that promises both, and rejects without it.
- An argument, an option, or a field of a statement is added to an existing method only when an implementation that ignores it still does all that the caller asked for, such as for a hint that affects only speed.
- An existing driver never calls a new handler of `ListenHandlers`, so a subscription that depends on one is a new method of the driver too.
- A new field of a result, such as of `DriverResult`, is optional and only adds information.
  An operation that cannot do without the field takes a method of its own, since the field turns out to be missing only after the statement has run and may have committed.

`listen` of a driver is required, since it was added before 1.0.

## Names of new methods

A new method has a plain name, such as `stream`, so an implementation that already has a member of its own under that name may stop type-checking, or have it called as the new method.
Keys of `Symbol.for` would exclude such a collision, but each author who implements an operation would import its key and write `[stream]`, and a collision is unlikely in an object written for the contract.

## An argument of an existing method

`execute(statement, { lockTimeout })` would keep one method for every way to run a statement, and options would combine without a method for each combination.
But an implementation written for `execute(statement)` satisfies the type and drops the argument, including in a wrapper, so the statement would run without its timeout.

## Declared capabilities

An implementation could list the options that it honors, such as `supports: ["lockTimeout"]`, and the caller would reject an option that is not listed.
But a wrapper that spreads a driver and replaces `execute` copies the list and drops the argument:

```ts
const timed: Driver = {
  ...driver,
  execute: statement => measure(() => driver.execute(statement)),
}
```

With a method of its own, the operation works through such a wrapper, though without the code of the wrapper, such as `measure`.
A wrapper that lists its methods lacks the new one, as any implementation written before it does.

## A required method

A required method would make a compiler report every implementation without it, but it would break them, so it takes a major version.
