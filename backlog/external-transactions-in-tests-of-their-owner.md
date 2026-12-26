# External transactions in the tests of their owner

An external transaction counts as a transaction of `transaction`, so code under test that takes a lock or joins a transaction in a test transaction of its owner does not start a transaction of its own where it does in production ([transactions](../contributing/architecture/transactions.md#external-transactions)).

- Decide whether `externalTransaction` takes whether its transaction counts.
- By default it counts, as [documented](../docs/database/interop.md), so leaving it out is an option.
