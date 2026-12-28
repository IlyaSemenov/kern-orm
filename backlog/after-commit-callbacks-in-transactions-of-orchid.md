# After-commit callbacks in transactions of Orchid

[`runInOrchidTransaction`](../contributing/architecture/orchid-interop.md#external-transactions-of-a-native-instance) gives its connection no `afterCommit`, so `afterCommit` of the database throws in it.
Give the connection an `afterCommit` over `$afterCommit` of the Orchid instance, which drops the hooks of a nested `$transaction` that rolled back:

- Run the callbacks one after another, although Orchid starts all hooks at once: add a hook for each callback that waits for the previous ones, since Orchid drops hooks by the savepoint that added them, and one hook for all callbacks would keep those of a savepoint that rolled back, or drop those of others.
- Decide what `afterCommit` does in a test transaction outside a `$transaction`.
- Test a callback of a nested `$transaction` that rolls back while the outermost one commits, with callbacks added before and after it.
