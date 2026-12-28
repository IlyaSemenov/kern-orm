# Native results of drivers

Reading the values that a client decodes itself, rather than the text of every value, to make queries of kern-orm faster.
Native values also let the Orchid adapter return the values of [Bun SQL](orchid-on-bun-sql.md#native-results-of-bun) and read [large results](#large-results-of-orchid-on-postgresjs) of postgres.js.

Drivers return every value as text, and types decode it ([decision for Bun SQL](../contributing/decisions/drivers/bun-sql-results.md)).
The work fits a minor version of 1.x while `execute` keeps returning text and the generated SQL gives the same values.

## Measurements

Time of a query of SQL text with one parameter on Bun 1.5.0 and postgres.js 4.4.0 with local PostgreSQL 19, as a ratio to the client that returns its own records; medians of three runs, on a pool of one connection.
Every variant uses the extended protocol without a named prepared statement, and all but the client build the same records:

- **Kern** runs the query of kern-db.
- **Text** calls Bun SQL directly on a reserved connection, reads text, and decodes it with the types of Kern.
- **Native** calls the client directly, on Bun SQL on a reserved connection, reads positional rows of its values, and decodes only `timestamptz` with the type of Kern, from a column cast to `text`.

| Row       |   Rows | Bun SQL, Kern | Bun SQL, text | Bun SQL, native | postgres.js, Kern | postgres.js, native |
| --------- | -----: | ------------: | ------------: | --------------: | ----------------: | ------------------: |
| 3 columns |      1 |         1.16× |         0.96× |           1.01× |             1.08× |               0.98× |
| 3 columns |    100 |         1.29× |         1.17× |           1.06× |             1.14× |               0.99× |
| 3 columns | 10,000 |         1.81× |         1.69× |           0.99× |             2.03× |               1.07× |
| 9 columns |      1 |         1.11× |         0.95× |           1.03× |             1.06× |               1.00× |
| 9 columns |    100 |         1.39× |         1.30× |           1.15× |             1.24× |               1.14× |
| 9 columns | 10,000 |         1.56× |         1.50× |           1.19× |             1.28× |               1.19× |

The row of 3 columns has an `integer`, a `boolean`, and a short `text`.
The row of 9 columns has two `integer`, a `boolean`, two short `text`, a `text` of 200 characters, a `double precision`, a `timestamptz`, and a `jsonb` of a number and an array of two strings.

On Bun SQL, the text variant is close to Kern for 10,000 rows, and faster than the client for one row.
Only the variants of Kern include the building of the query and the checks of kern-db, so the native ones do not tell what a query of Kern would take.

## Queries of Kern

- Find with a CPU profile what the conversion to strings, the decoders, and the building of records take, since a part of the gain may need no native results.
- Keep `rows` of the result of `execute` as text, which an application may read, also in a wrapper such as `{ ...driver, execute }` that measures or logs statements or returns a result of its own.
  So the native path cannot be a new method that the spread copies, which would bypass the `execute` of the wrapper after an update of kern-db, nor native values that `execute` returns in `rows`.
- Take the native path only when kern-db recognizes the driver and the connection as its own objects, as the registry of the [prototype](#queries-that-need-native-values) does, and the text path otherwise, such as for a wrapper, a custom driver, or an `ExternalConnection`.
  A replaced `execute` of the `Database`, the driver, or the connection must also take the text path, although the object is the same: `query.test.ts` of kern-db checks that a query runs the `execute` that the database has when it is sent.
  This changes no contract, so it is safe in 1.x, but does not make these faster.
  Test a wrapper and an `execute` replaced after the query is created, on the pool and in a transaction.
- Check whether a wrapper can get native values too without a change of the contract, and without building both forms of a result.
- A native value is usable only where it equals what the type of the column decodes.
  Those of `integer`, `boolean`, and `text` do; Bun gives `bigint` as a string unless its client has `bigint: true`, a `Date` of `timestamptz` loses microseconds, and JSON `null` reads as SQL `NULL`.
- Bun chooses raw or native results for the whole statement, so cast the other columns to text in the selection, which kern-orm builds, and decode them as now.
  The cast must give the text that the decoder reads today: `::text` drops the trailing spaces of `char(3)`.
  `packScalar` of `packages/orm/src/lowering/nested.ts` casts so for nested rows, by `castToText` of the type of a column, and otherwise by `format`, which reads the value twice, so `packField` keeps an expression from being evaluated twice.
  Test `char(3)`, a type of the application without `castToText`, and `nextval`, which must advance the sequence once.
  Check what the cast costs and whether it changes sorting, grouping, or a union of the query.
- A type of the application, or a changed parser of a client of postgres.js, must keep its decoding: decide how a type states that it takes the native value.
- A query of SQL text does not build its selection, so the cast does not fit it.
- Nested rows come as JSON, whose parsing native results do not change; measure queries with relations apart.
- Measure on Node.js and with node-postgres too, whose parsers can be chosen for each query.

## Queries that need native values

Orchid expects the values of its client, so its query must reject before any SQL where they are not available, rather than get text.
This takes an operation of its own.

A prototype of the operation for Bun SQL kept `Database`, `Driver`, and `Connection` unchanged, which shows that 1.x can add the operation:

- `executeBunSql(database, { text, parameters, mode })` of `kern-db/bun-sql` ran one statement with JavaScript values and returned the records, the positional rows, or the text rows of Bun, with the types of that client.
- A private `WeakMap` gave the operation of each driver and connection, with a symbol of its protocol, and the wrappers of connections for events, lost connections, and sessions passed it on.
- The coordinator chose the connection as for `execute`, and rejected before any SQL, also before the savepoint of a test transaction, unless both the driver and that connection had the protocol; a query without values on a text-only `ExternalConnection` rejected too.
  Checking only the connection let a wrapper `{ ...driver }` reject the operation on the pool but run it in a transaction, past the `execute` of the wrapper.
- It needed the database and the driver of the same copy of kern-db, and rejected a wrapper of a driver and an `ExternalConnection`.

Before building it, compare it with an optional method of the contract, by which [new operations are added](../contributing/decisions/drivers/new-operations-of-contracts.md): the method works through wrappers, across copies of kern-db, and for custom drivers, but makes the operation public.
Do not add a public operation that takes any client, or access to the connection of the client.

The operation must keep what `execute` guarantees:

- one statement in a text;
- the order of statements on a connection, and the classification of errors;
- the events of `onStatement`, with the values that were sent;
- the connection of the current transaction, session, test transaction, or copy of the database.

`execute` does not reject transaction control, such as `COMMIT`; the [adapters check it](../contributing/decisions/transactions/transaction-control-in-sql-text.md) in the SQL text of their users.
The prototype also checked it in `executeBunSql`; decide whether the operation needs its own check when only the adapter calls it.

## Large results of Orchid on postgres.js

If large reads limit an application using the adapter, benchmark letting postgres.js decode its Orchid queries directly while Kern continues to return text for ordinary queries.
The [benchmark](../benchmarks/suites/orchid-interop.md) measures the headroom and compares fusing text conversion with letting postgres.js build Orchid rows directly.
Design this path together with the [operation of native values](#queries-that-need-native-values).
Specify how the path preserves pooled and reserved routing, error classification, codec metadata, and the adapter's object and array result semantics before expanding the driver contract.
