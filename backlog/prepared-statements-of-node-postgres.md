# Prepared statements of node-postgres

The node-postgres driver runs a statement marked with `prepare` as a prepared statement of its client, as the postgres.js driver does, rather than unprepared.

`pg` prepares a query with `name` once on each client, but leaves the rest of the [contract](../architecture/drivers.md) to the driver:

- Names: derive the name of a statement from its text, and keep the names of each client apart from the queries with `name` that other code of the application sends on the same pool, since `pg` rejects another text under a name that the client has prepared.
- A bound of the prepared statements of each client: `pg` keeps them for the life of the client, so a text with varying fragments, such as `IN` of lists of varying length, grows them without a bound.
  Decide between running a statement unprepared beyond the bound, and closing the least recently used one, as postgres.js does, which `pg` has no public API for and which `DEALLOCATE` cannot do in a failed transaction.
- Preparing again: after `26000` of a statement that PostgreSQL no longer has, such as after `DEALLOCATE ALL`, and `0A000` of `RevalidateCachedQuery` of a cached plan whose result types changed, prepare the statement under a new name.
- Retrying: run the statement again only when PostgreSQL rejected it before `BindComplete` and the connection is idle; an error of the same code that a function raises while the statement runs, such as from a plan of PL/pgSQL, may follow its changes.
  `pg` reports `BindComplete` only as an event of `client.connection`, which is not public.
- An option of `nodePostgresDriver` that runs every statement unprepared, such as for a pooler without prepared statements, since `pg` has no option of its own.
