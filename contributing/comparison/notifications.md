# Notifications

## Listening again after a lost connection

`listen` of the drivers of postgres.js and node-postgres listens to their channels again on a new connection after a lost one, retrying a failed attempt after a delay, runs `onListening` again, so that the caller reads what was committed while the connection was lost, and passes to `onError` the errors of the failed attempts that the client reports to the driver; the driver of Bun SQL relies on `sql.listen` as it is.

- Postgres.js, differs: `sql.listen` sends `LISTEN` of each channel again when its listening connection closes, retries a failed attempt after the delay of its `backoff` option, and runs `onlisten` again, but drops the errors of these attempts ([source](https://github.com/porsager/postgres/blob/v4.1.0/src/index.js#L378-L404), [issue](https://github.com/porsager/postgres/issues/1367)).
- Bun SQL 1.4.5, differs: `sql.listen` reconnects with exponential backoff, subscribes to every channel again, and runs `onlisten` again, but takes no handler of the failures of these attempts ([docs](https://bun.com/reference/bun/SQL/listen)).
- node-postgres, lacks: a client emits `notification`, and the application opens a new client and sends `LISTEN` again after a lost connection itself ([docs](https://node-postgres.com/apis/client#notification)).

## Closing a subscription while its channel waits for a retry

Closing the last subscription of a driver ends its listening connection and its retries, so that they no longer hold the process.

- Postgres.js, fails: `unlisten` of the last listener of a channel removes the channel but leaves the timer of its pending retry, which holds the process until it fires ([source](https://github.com/porsager/postgres/blob/v4.1.0/src/index.js#L441-L446)).

## Listening with a client of custom types named for fetching

`listen` of the driver of postgres.js works with a client of custom types named by their PostgreSQL names, such as `{ to: "text", from: ["text"] }`, which postgres.js resolves by fetching the types.

- Postgres.js, fails: `sql.listen` creates its listening client without fetching types from the options of the client, and the constructor rejects custom types named for fetching without it, so every `sql.listen` of such a client rejects with `TYPE_NOT_FOUND` ([source](https://github.com/porsager/postgres/blob/v4.1.0/src/index.js#L368-L377), [constructor](https://github.com/porsager/postgres/blob/v4.1.0/src/index.js#L55-L56)).
