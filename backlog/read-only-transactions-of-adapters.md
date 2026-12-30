# Read-only transactions of the adapters

`@kern-orm/orchid-interop` rejects `readOnly` and `deferrable` of `orchid.$transaction`, and `@kern-orm/knex-interop` rejects `readOnly: true` of `knex.transaction`, although `$transaction` of kern-orm has both options.
An application that starts a `REPEATABLE READ READ ONLY` transaction with Orchid or Knex, such as to compare two versions of a document, must start it with `db.$transaction` instead when it moves to the adapter.

- Start once a version of `kern-db` with these options is released, and raise the minimum of `kern-db` in `peerDependencies` of both adapters to it in the same change: an earlier version ignores the options, so a transaction could write.
- Pass `readOnly` and `deferrable` of `$transaction` of Orchid as they are.
- Pass `readOnly: true` of Knex, and drop `readOnly: false`, which has no effect in Knex, while Kern rejects it inside a read-only transaction.
