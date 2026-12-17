# Bun SQL

`bunSqlDriver` takes a Bun SQL PostgreSQL pool on Bun 1.4.4 or newer, whose results expose PostgreSQL result column names and type OIDs even when there are no rows.
It requires `prepare: false` for [text results](../../decisions/drivers/bun-sql-results.md).
It requires original result column names because Bun applies its column transform to raw result metadata.
It sends text parameters with `unsafe` and wraps a parameterless `unsafe` fragment in a tagged query to use the extended protocol even without parameters.
Scripts use the simple protocol.

The driver reserves a connection even for a single pooled operation so that it can detect a transaction left open.
Bun can allow a pooled script to leave an explicit transaction open, and `release()` discards such a connection without telling its caller.
A single statement that starts a block from idle is identified by its server command tag.
For a successful script with a `BEGIN` or `START TRANSACTION` tag, the driver probes the reserved connection with a savepoint, since `COMMIT AND CHAIN` has the same tag as `COMMIT`.
SQLSTATE `25P01` means the script ended outside a block and can appear in the server log for a successful script.
When the probe succeeds, the driver closes the connection and rejects the script.
Bun checks the server's transaction status on release, including after a rejected statement.

The driver classifies server errors by Bun's `severity` and `errno`, which carries the PostgreSQL SQLSTATE.
If returning a pooled connection fails after a successful operation, the driver reports a `ConnectionError`.
If the operation also failed, its original error takes precedence.
The driver serializes operations of a reservation so that it can reject queued statements after a connection failure.
It closes a broken connection and counts pending reservations so that closing the pool drains them.

Its `listen` registers each subscription with `sql.listen`, the only access of Bun SQL to notifications, which listens on a connection of its own and reconnects by itself:

- Bun retries the `LISTEN` of a lost connection on its own schedule and gives no failure of these attempts to the application, so of the failures to connect and `LISTEN`, `onError` gets only those of a first `LISTEN`.
- `sql.listen` resolves before it gives `unlisten`, so a closed subscription releases a pending first `LISTEN` only when it completes or the driver closes, whose `sql.close()` ends a pending connection attempt.
- Bun may run `onListening` of a subscription that joins while it listens to the channel again.
