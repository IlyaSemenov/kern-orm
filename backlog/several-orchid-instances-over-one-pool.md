# Several Orchid instances over one pool

`createOrchidInterop` opens a pool for one set of tables, so an application with several Orchid instances over one pool cannot move them one by one.
Add a factory that opens the pool and initializes the codecs once and returns the `database` and a function that creates an instance for a set of tables, since an instance over a `Database` that the application created would need a client with the codecs of Orchid.

- In a prototype, instances with the same table keys shared transactions of either ORM, nested rollbacks, concurrent tenants by `searchPath`, and test transactions.
- Decide what `$close` of such an instance does: in the prototype it does nothing, and only the database closes the pool, while `$close` of the instance of `createOrchidInterop` closes it.
- Name the factory, and decide whether `createOrchidInterop` stays beside it, together with the shape of the factory [on Bun SQL](orchid-on-bun-sql.md#package).
