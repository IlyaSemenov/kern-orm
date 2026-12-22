# Knex on a Kern database through its client and transaction classes

An application of Knex or Objection.js that moves to kern-orm needs the queries of both in one transaction, also when it uses Orchid ORM on the same database.
The adapter extends the PostgreSQL client and transaction classes of Knex, so that every statement runs through `Database.execute` and every transaction through `Database.transaction`.
Kern owns the connections, transactions, savepoints, and test levels, as for the [Orchid adapter](orchid-adapter.md), and the application keeps its builders, models, `trx`, and events.
The package targets Knex rather than Objection.js, which reaches the database only through a Knex instance, so one adapter serves both.

Both classes are modules that Knex does not document.
The range of the peer dependency accepts later releases of Knex 2 and 3, which may change them and break the adapter; the tests run only the lowest and the highest version that the package was tested with.

## A client of `pg` over Kern

Knex takes the classes of `pg` by overriding `_driver` of its client, so a `Client` that forwards `query` to Kern would need no transaction class.
Knex would then send `BEGIN`, `COMMIT`, and savepoints as SQL, which the client would have to parse back into the callbacks of `Database.transaction`, and it would hold a connection for each transaction, while Kern assigns it by the async context.
A query without `trx` would also take another connection from the pool of Knex instead of joining the ambient transaction.

## Transactions of Kern on a connection of Knex

Knex could keep its pool and transactions, with Kern in `externalTransaction` on the connection of each `trx`.
It would need no change of Knex, but only code that has the `trx` could enter the transaction, `externalTransaction` rejects on a database of `test: true`, and Orchid ORM could not take part.

## Transactions without a callback

`await knex.transaction()` returns a `trx` that the code ends later, and Objection.js has `transaction.start` for it.
The adapter could keep the callback of `Database.transaction` pending until `trx.commit()`, and queries on that `trx` would work.
Queries without `trx`, which are all those of kern-orm and Orchid ORM, would run outside the transaction with no error, since the async context of a callback does not reach the code that awaited `transaction()`.
So the adapter rejects such a transaction.
Revisit the choice when an application needs these transactions for queries that all take `trx`; an option of `createKnexInterop` could then allow them.

## Serializers and parsers of the package

Serializing the bindings without `pg` would remove a peer dependency from an application on another driver.
It would copy `prepareValue`, `DatabaseError`, and the parsers of `pg-types`, and lose the parsers that the application set with `pg.types.setTypeParser`; an application of Knex on PostgreSQL has `pg` installed already.
