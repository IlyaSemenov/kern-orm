# Listening through `sql.listen` of postgres.js

Switch `listen` of the driver of postgres.js from a client of its own over `createSessionListener` to `sql.listen` over `createRegistrationListener`, as the driver of Bun SQL does, once postgres.js fixes what made the driver create its own client ([decision](../contributing/decisions/drivers/listening-connections.md#sqllisten-of-postgresjs)):

- `sql.listen` of a client with custom types given by name rejects with `TYPE_NOT_FOUND` ([porsager/postgres#1366](https://github.com/porsager/postgres/issues/1366));
- failures of the `LISTEN` after a lost connection reach no handler ([porsager/postgres#1367](https://github.com/porsager/postgres/issues/1367));
- a listener that joins a channel while postgres.js listens to it again gets `onlisten` twice ([porsager/postgres#1368](https://github.com/porsager/postgres/issues/1368)).

Raise the minimum version of `postgres` to the one that fixes them.
The switch removes `openPostgresJsSession`, the check of a client of another copy of postgres.js with its test, the runtime import of `postgres` by the driver, and the reliance on its undocumented `shared` option.
Until postgres.js gives a way to cancel a pending first `LISTEN`, a closed subscription keeps its attempt, and the process, until the server answers, the attempt times out, or the driver closes, as with Bun SQL.
