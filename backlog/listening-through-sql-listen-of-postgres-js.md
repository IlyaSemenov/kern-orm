# Listening through `sql.listen` of postgres.js

Switch `listen` of the driver of postgres.js from a client of its own over `createSessionListener` to `sql.listen` over `createRegistrationListener`, as the driver of Bun SQL does, once postgres.js fixes what still makes the driver create its own client ([decision](../contributing/decisions/drivers/listening-connections.md#sqllisten-of-postgresjs)):

- when the connection is lost while postgres.js listens to the channels again, both the loss and the rejected `LISTEN` start another attempt, so the attempts multiply without a delay while the server keeps dropping the connection, and `onlisten` runs once for each of them after the server recovers ([porsager/postgres#1434](https://github.com/porsager/postgres/issues/1434)).

In 4.4.0, the fault is in `Listen` of `src/index.js`: `onclose` listens again also to a channel whose `LISTEN` is pending or waits for its retry.
Skipping such channels there, whose own retry follows with a delay, fixed it in a trial.

Raise the minimum version of `postgres` to the one that fixes it, which is a major change after 1.0.
The switch removes `openPostgresJsSession`, the check of a client of another copy of postgres.js with its test, the runtime import of `postgres` by the driver, and the reliance on its undocumented `shared` option.

It relaxes the contract of `Driver.listen` for this driver:

- postgres.js keeps the listening connection, which does not hold the process, after the last subscription closes until the driver closes.
- Until postgres.js gives a way to cancel a pending first `LISTEN`, a closed subscription keeps its attempt, and the process, until the server answers, the attempt times out, or the driver closes, as with Bun SQL.
