# Listening connections of the drivers

The drivers of postgres.js and node-postgres listen on a client of their own, outside the pool, whose statements the listener of kern-db (`createSessionListener`) alone decides: it sends `LISTEN` and `UNLISTEN` one at a time, reconnects after one delay per driver, and ignores the events of a session that it ended.
The driver of postgres.js creates the client with the imported `postgres` from the options of the client of the application, as postgres.js creates the client of its own `sql.listen`; the driver of node-postgres creates it as the pool creates its clients.
The driver of Bun SQL registers each subscription with `sql.listen`, the only access of Bun SQL to notifications.

An error that `onNotification` or `onListening` throws, or with which its promise rejects, goes to `onError` of its subscription.

## `sql.listen` of postgres.js

The driver of postgres.js could register each subscription with `sql.listen`, as the driver of Bun SQL does.
It needs no listener code in kern-db and no undocumented behavior of postgres.js, but, as checked in postgres.js 4.0.0, 4.1.0, 4.1.1, and 4.2.0:

- 4.0.0 sends `LISTEN` once after a lost connection; when that attempt fails, such as while the server restarts, the subscription is lost, and a later `sql.listen` of the channel rejects at once with the error of the failed attempt.
- 4.1.0 and 4.1.1 retry that `LISTEN` after a delay, but `unlisten` of the last listener of a channel leaves the timer of its retry, which holds the process; 4.2.0 clears it.
- A client with a custom type named for fetching, such as `{ to: "text", from: ["text"] }`, rejects every `sql.listen` with `TYPE_NOT_FOUND`, since its listening client does not fetch types; the driver of kern-db accepts such a client. ([porsager/postgres#1366](https://github.com/porsager/postgres/issues/1366))
- The errors of the `LISTEN` of a reconnection are dropped, so `onError` would get none ([porsager/postgres#1367](https://github.com/porsager/postgres/issues/1367)).
- `sql.listen` gives `unlisten` only once its first `LISTEN` completes, so closing a subscription cannot end an attempt that waits for the server, and 4.1.0 and later hold the process with an interval meanwhile.
- A listener that joins a channel while postgres.js listens to it again gets `onlisten` twice ([porsager/postgres#1368](https://github.com/porsager/postgres/issues/1368)).

Requiring 4.2.0 would fix only the first two.
The chosen client costs a reliance on `postgres` taking the options that it parsed as they are, by their `shared` field, which postgres.js does for the clients of its own `sql.listen` and `sql.subscribe` in every version 4 but does not document, and `listen` of the driver throws for a client of another copy of postgres.js, whose options the imported copy may read otherwise.

## A client of the pool of node-postgres

The driver of node-postgres could listen on a client that it holds from `pool.connect()`, which the pool would create and verify with its hooks, `onConnect` and `verify`, and its events, such as `connect`, as any client of its own.
But the client would take a connection of `max` for as long as a subscription stays, so a statement on a pool of one connection would wait for the subscription to close.
The chosen client runs `onConnect` itself; `listen` of the driver throws for a pool with `verify`, which `pg` calls with a client of the pool.

## Errors of handlers thrown as uncaught

Bun SQL reports an error that `onnotify` of `sql.listen` throws as an uncaught exception, which shows a fault of a handler without `onError`.
Node.js terminates the process at an uncaught exception, with every subscription and statement of the application, so a fault of one handler would reach the others, which the contract of `listen` keeps apart.
