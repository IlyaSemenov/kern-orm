# Explaining a statement in a transaction of a `Database`

`explainStatement` takes a `Database` and runs in a transaction of it, which it rolls back by rejecting its callback with an error of its own:

```ts
await explainStatement(database, statement, { plan: "generic" })
```

- A connection, or any executor of statements of one session, with `BEGIN` and `ROLLBACK` sent by the helper, would also take a target that is not a `Database`, such as a wrapper of a connection that rewrites the names of a statement.
  On a connection already in a transaction, PostgreSQL only warns of the `BEGIN`, and the `ROLLBACK` of the helper ends the transaction of the caller.
  It cannot take the connection of a test transaction or of a transaction of the code under test, which a test reaches only through its `Database`.
  A transaction of a `Database` is a nested transaction there, which rolls back only the statements of the helper.
