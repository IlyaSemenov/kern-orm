# `$openSession` of a `Db`

A `Db` has `$session` but no `$openSession`, so code that has only a `Db` opens a session through `$database`, and a `Db` over a function that returns its database does not check that database in the callbacks of `run`, as it does in those of `$session` ([transactions](../contributing/architecture/transactions.md#open-sessions)).

- Decide whether a `Db` gets `$openSession` with that check.
