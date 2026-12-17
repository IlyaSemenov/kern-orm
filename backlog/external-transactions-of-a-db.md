# `$externalTransaction` of a `Db`

A `Db` has no `$externalTransaction`, so code that has only a `Db` runs an external transaction through `$database`, and a `Db` over a function that returns its database does not check that database in the callback, as it does in that of `$transaction` ([transactions](../contributing/architecture/transactions.md#external-transactions)).
