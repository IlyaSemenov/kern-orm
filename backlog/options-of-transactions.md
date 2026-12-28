# Options of transactions

Options of `$transaction` beside `isolation`, `searchPath`, and `lockTimeout`.

## Access modes

`READ ONLY`, as `setAccessMode` of Kysely ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/kysely.ts)) and `readOnly` of Orchid ORM ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/transactions.md#transaction-options)) give, and `DEFERRABLE`, which PostgreSQL applies to a `SERIALIZABLE READ ONLY` transaction, as `deferrable` of Orchid ORM gives.

An application uses `REPEATABLE READ READ ONLY` to read a page and its details from one snapshot.

- Decide what a nested transaction with another mode does, as for `isolation`, which PostgreSQL sets for the whole transaction.

## Role and settings

The role and the settings of the statements of a transaction, by `SET LOCAL ROLE` and `set_config` with `is_local`, such as the user of a request for the policies of row-level security, or `random_page_cost` for one query whose plan would otherwise not use an HNSW index, as `role` and `setConfig` of Orchid ORM do ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/transactions.md#sql-session-context-in-transactions)).

- Decide whether a nested transaction with its own settings restores the settings of the enclosing one when it ends, as for `searchPath`.
  Test it after an error and after a rolled back savepoint too.

## Orchid adapter

In `@kern-orm/orchid-interop`, pass `readOnly`, `deferrable`, `role`, and `setConfig` of `$transaction` of Orchid to these options.
Support `role` and `setConfig` of `$withOptions` too, for the queries of its callback.
Restore the role and the settings after a nested transaction.
Options that stay unsupported must reject before running the callback or executing a query.
