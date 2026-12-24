# Extension points of kern-db

Users implement contracts of `kern-db`: [custom drivers](../docs/database/custom-drivers.md), a `StatementExecutor` of [`queryOn`](../docs/database/sql.md#statements-on-a-connection-or-a-driver), and the connection of a [transaction of another library](../docs/database/interop.md#transactions-of-another-library).
Authors of other query builders build on [`kern-db/builder`](../docs/database/query-builders.md).
After 1.0, a new required member of such a contract breaks the implementations of users, and a new argument of an existing member is ignored by an implementation that does not read it.

Scenarios that would extend them:

- [lock timeout of one statement](lock-timeout-of-one-statement.md): an executor that cannot enforce the timeout must reject rather than run the statement without it;
- [native savepoints of external transactions](native-savepoints-of-external-transactions.md): a `savepoint` of `ExternalConnection`;
- [execution of queries](execution-of-queries.md): prepared statements, streaming of results, and cancelling queries.

## Work before 1.0

- Decide how these contracts gain an operation in a minor version, so that an implementation without it keeps working or rejects the operation, and never ignores it silently.
- Review the current members of the contracts and of `kern-db/builder` for what 1.x should not keep.
  After 1.0, a function of `kern-db/builder` can be added in a minor version, but removed or changed only in 2.0, since a `kern-orm` that is already published may call it.
  For example, joins that need a new function are released as `kern-db` 1.1 and `kern-orm` 1.16, which requires `^1.1.0`; `kern-orm` 1.15, which requires `^1.0.0`, must keep working with `kern-db` 1.1.
