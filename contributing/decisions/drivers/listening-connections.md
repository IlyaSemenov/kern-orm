# Listening connections of the drivers

The drivers of postgres.js and node-postgres listen on a client of their own, outside the pool, whose statements the listener of kern-db (`createSessionListener`) alone decides: it sends `LISTEN` and `UNLISTEN` one at a time, reconnects after one delay per driver, and ignores the events of a session that it ended.
The driver of postgres.js creates the client with the imported `postgres` from the options of the client of the application, as postgres.js creates the client of its own `sql.listen`; the driver of node-postgres creates it as the pool creates its clients.
The driver of Bun SQL registers each subscription with `sql.listen`, the only access of Bun SQL to notifications.

An error that `onNotification` or `onListening` throws, or with which its promise rejects, goes to `onError` of its subscription.

## `sql.listen` of postgres.js

The driver of postgres.js could register each subscription with `sql.listen`, as the driver of Bun SQL does.
It needs no undocumented behavior of postgres.js, but, as checked in postgres.js 4.0.0 to 4.4.0:

- When the connection is lost while postgres.js sends `LISTEN` again after an earlier loss, every version since 4.1.0 starts two attempts instead of one, the first of them without a delay ([porsager/postgres#1434](https://github.com/porsager/postgres/issues/1434)).
  While a proxy dropped each connection at its `LISTEN`, one subscription opened about 600 connections a second in 4.2.0, 4.3.0, and 4.4.0, and `onlisten` then ran more than a thousand times once the proxy let it through; the listener of kern-db opened 3 connections in 3 seconds and ran `onListening` once.
- `sql.listen` gives `unlisten` only once its first `LISTEN` completes, so closing a subscription cannot end an attempt that waits for the server, which holds the process meanwhile.
- After the last subscription closes, postgres.js keeps the listening connection until the client ends, without holding the process.
- Versions before 4.3.0 reject every `sql.listen` of a client with a custom type named for fetching with `TYPE_NOT_FOUND`, drop the errors of listening again, and run `onlisten` twice for a listener that joins meanwhile; 4.0.0 also loses the subscription when its first attempt to listen again fails.

The chosen client costs a reliance on `postgres` taking the options that it parsed as they are, by their `shared` field, which postgres.js does for the clients of its own `sql.listen` and `sql.subscribe` in every version 4 but does not document, and `listen` of the driver throws for a client of another copy of postgres.js, whose options the imported copy may read otherwise.

## A client of the pool of node-postgres

The driver of node-postgres could listen on a client that it holds from `pool.connect()`, which the pool would create and verify with its hooks, `onConnect` and `verify`, and its events, such as `connect`, as any client of its own.
But the client would take a connection of `max` for as long as a subscription stays, so a statement on a pool of one connection would wait for the subscription to close.
The chosen client runs `onConnect` itself; `listen` of the driver throws for a pool with `verify`, which `pg` calls with a client of the pool.

## Errors of handlers thrown as uncaught

Bun SQL reports an error that `onnotify` of `sql.listen` throws as an uncaught exception, which shows a fault of a handler without `onError`.
Node.js terminates the process at an uncaught exception, with every subscription and statement of the application, so a fault of one handler would reach the others, which the contract of `listen` keeps apart.
