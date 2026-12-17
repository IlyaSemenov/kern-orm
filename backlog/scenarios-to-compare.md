# Scenarios to compare

Scenarios worth comparing that the topics of [contributing/comparison/](../contributing/comparison.md#topics) do not cover yet, kept as one queue of candidates for research:

- Errors of drivers classified as a statement that PostgreSQL rejected or a lost connection, across clients.
- A connection returned to the pool in a transaction, such as after a failed `COMMIT` or a `BEGIN` sent outside a transaction.
- A transaction whose connection fails: whether it may have been committed, and whether it commits after its callback caught the error.
- The isolation level of a nested transaction, which PostgreSQL sets only for a whole transaction.
- Statements that PostgreSQL rejects in a transaction block, such as `CREATE INDEX CONCURRENTLY`, on one connection with its search path.
