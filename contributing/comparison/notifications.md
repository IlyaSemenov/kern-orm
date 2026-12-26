# Notifications

## Listening again after a lost connection

`listen` of the drivers of postgres.js and node-postgres listens to their channels again on a new connection after a lost one, retrying a failed attempt after a delay, runs `onListening` again, so that the caller reads what was committed while the connection was lost, and passes to `onError` the errors of the failed attempts that the client reports to the driver; the driver of Bun SQL relies on `sql.listen` as it is.

- Postgres.js 4.4.0, same: `sql.listen` sends `LISTEN` of each channel again when its listening connection closes, retries a failed attempt after the delay of its `backoff` option, runs `onlisten` again, and passes the errors of the loss and of these attempts to `onerror` ([source](https://github.com/porsager/postgres/blob/v4.4.0/src/index.js#L413-L451)).
- Bun SQL 1.4.5, differs: `sql.listen` reconnects with exponential backoff, subscribes to every channel again, and runs `onlisten` again, but takes no handler of the failures of these attempts ([docs](https://bun.com/reference/bun/SQL/listen)).
- node-postgres, lacks: a client emits `notification`, and the application opens a new client and sends `LISTEN` again after a lost connection itself ([docs](https://node-postgres.com/apis/client#notification)).

## Losing the connection again while listening again

When the connection is lost again before its `LISTEN` completes, the drivers of postgres.js and node-postgres make one more attempt after a delay, and `onListening` runs once when an attempt succeeds.

- Postgres.js 4.4.0, fails: the loss and the rejected `LISTEN` each start an attempt, the first without a delay, so the attempts multiply while the server drops the connections, and `onlisten` runs once for each attempt that succeeds ([source](https://github.com/porsager/postgres/blob/v4.4.0/src/index.js#L413-L451), [issue](https://github.com/porsager/postgres/issues/1434)).

## Closing a subscription while its channel waits for a retry

Closing the last subscription of a driver ends its listening connection and its retries, so that they no longer hold the process.

- Postgres.js 4.4.0, differs: `unlisten` of the last listener of a channel ends its retries and stops holding the process, but the listening connection stays open until the client ends ([source](https://github.com/porsager/postgres/blob/v4.4.0/src/index.js#L489-L504)).

## Listening with a client of custom types named for fetching

`listen` of the driver of postgres.js works with a client of custom types named by their PostgreSQL names, such as `{ to: "text", from: ["text"] }`, which postgres.js resolves by fetching the types.

- Postgres.js 4.4.0, same: `sql.listen` leaves the custom types out of its listening client ([source](https://github.com/porsager/postgres/blob/v4.4.0/src/index.js#L400-L425)).
