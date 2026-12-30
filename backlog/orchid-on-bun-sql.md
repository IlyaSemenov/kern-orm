# Orchid on Bun SQL

Run `createOrchidInterop` of `@kern-orm/orchid-interop` on a pool of Bun SQL, for an application of Orchid ORM on Bun SQL, with the pool and the transactions owned by Kern, as on postgres.js ([#3](https://github.com/IlyaSemenov/kern-orm/issues/3)).
The [application that asked for it](https://github.com/romeerez/orchid-orm/issues/954#issuecomment-8045311334) already uses `prepare: false` and reads every result as text through a patch of Orchid of its own.

Two prototypes, on Bun 1.5.0, PostgreSQL 19, Orchid ORM 1.78.61, and pqb 0.73.50, passed the acceptance tests of the adapter on Bun SQL.
Both reuse the bridge of the adapter and need no breaking change of kern-db, so the work fits a minor version of 1.x.

## Bridge

The bridge of `adapter.ts` depends on postgres.js only in what it reads from the client.
Pass it the `errorFields` of the driver adapter of Orchid for the client of the pool, and the functions that return the database, the user, the host, and the search path.
The rest of the metadata, such as `schemaConfig`, comes from the driver adapter of the codecs, which can be of another driver.
Create the pool with `Adapter.configure` of `orchid-orm/bun` and `prepare: false`, which [`bunSqlDriver`](../contributing/architecture/drivers/bun-sql.md) requires, and reject `prepare: true` and the options that the adapter rejects on postgres.js.

## Values

The required [`codecs` option](../contributing/architecture/orchid-interop.md#execution-and-codecs) of `createOrchidInterop` separates the conversion of values from the client of the pool, so the [driver](#package) chooses only the pool.
Add `bunSqlCodecs()` in an entry point `codecs/bun-sql`, of the same shape as `postgresJsCodecs` and `nodePostgresCodecs`, without a default ([decision](../contributing/decisions/drivers/choice-of-orchid-codecs.md)).

`nodePostgresCodecs` sends text and parses text by the OIDs of columns, so it needs nothing of the driver.
In a check on Bun 1.5.0, a statement with its parameters and parsers gave the same values through `bunSqlDriver` as through `nodePostgresDriver`: strings of JSON, an integer array, `bytea`, `timestamptz`, `numeric`, and `NULL`.
`CodecsDefinition.createRunner` takes the postgres.js client of the pool, which only `postgresJsCodecs` uses: decide how its type tells which codecs fit which pool.

For the codecs of Bun, add the option `getNativeParameters` to `bunSqlDriver`, as [`postgresJsDriver` has](../contributing/decisions/drivers/native-parameters.md), and pass the values of Orchid through it:

```ts
bunSqlDriver(client, {
  getNativeParameters: statement => (statement as OrchidStatement)[orchidValues],
})
```

- The option chooses what the driver sends, while the member `getNativeParameters` of the contract `Driver` only tells `onStatement` what was sent, so a driver with the option must have both.
- Do not pass the values in `parameters` of the statement: `bunSqlDriver` happens to send them, but the contract allows only text and `null` there.

## Results

Orchid expects the values that Bun decodes, such as a `Date` for `timestamptz`, while the driver returns text.

### Decoding text in the adapter

The adapter decodes each column by its OID and needs nothing more from kern-db.
If the text suffices for the application that asked for the adapter, this can come first, as an option of `bunSqlCodecs`, such as `results: "text"`, that leaves the text to the application.

- Confirm the decoding that the application needs before choosing the option: whether the text is enough, or its decoder needs the column, since an OID cannot tell two declarations of one PostgreSQL type apart.
- Decoders that replace those of Bun must be written and kept in step with it, since Bun does not expose its own, while the adapter takes those of postgres.js from its client.
  A prototype with decoders of the common types differed from native Orchid in arrays of other types, such as `time[]`, `interval[]`, `point[]`, and `int4range[]`, which stayed text, and in `'0001-01-01 BC'::date`, which became an invalid date.
  Compare every type of `pg_type` and its array with Bun in a test before promising the same results as native Orchid.
- The decoding is slower than that of Bun, as [measured](#measurements).

### Native results of Bun

A driver that returns the values that Bun decodes gives the same results as native Orchid by construction, and nearly its speed.
It takes the operation of [native results of drivers](native-results-of-drivers.md#queries-that-need-native-values), which describes the prototype.
Prefer it for applications that rely on the decoding of Bun.

### Measurements

Time of a query with one parameter through the prototypes of the adapter, as a ratio to native Orchid, on a pool of one connection; medians of three runs.
A row has an `integer`, a `boolean`, a short `text`, a `timestamptz`, and a small `jsonb`.
The ratios include the building of rows of each prototype, not the decoding alone.

|   Rows | Native results | Text decoded in the adapter |
| -----: | -------------: | --------------------------: |
|      1 |          1.03× |                       1.05× |
|    100 |          1.01× |                       1.33× |
| 10,000 |          0.99× |                       1.89× |

## Package

- `createOrchidInterop` stays the only factory, in the root entry point, and takes the client of the pool in a required `driver` option of the same shape as `codecs`, instead of `connection`, without a default ([decision](../contributing/decisions/drivers/choice-of-orchid-codecs.md#entry-points-outside-codecs)):

  ```ts
  import { createOrchidInterop } from "@kern-orm/orchid-interop"
  import { nodePostgresCodecs } from "@kern-orm/orchid-interop/codecs/node-postgres"
  import { bunSqlDriver } from "@kern-orm/orchid-interop/drivers/bun-sql"

  await createOrchidInterop({
    driver: bunSqlDriver({ databaseURL }),
    codecs: nodePostgresCodecs(),
  })
  ```

- Export the drivers from `drivers/postgres-js` and `drivers/bun-sql`, and move what the root entry point reads from postgres.js to the former: the configuration of the pool, the unsupported options, the copies for `connectToDatabase`, the metadata of the connection, and `errorFields`.
- Decide the names of the factories: `bunSqlDriver` and `postgresJsDriver` of kern-db take a client, while these take the options of the connection.
- An application on Bun SQL must not install or load postgres.js, so `postgres` becomes an optional peer dependency, and neither the root entry point nor `drivers/bun-sql` may load it.
  `runInOrchidTransaction`, which the root entry point exports, loads it through `kern-db/postgres-js`: decide which entry point it moves to.
- Replacing `connection` is a breaking change of the package, which has a version of its own below 1.0, so it needs no major version of the core packages.
- Raise the peer range of kern-db to the first minor version with the option or the operation that the driver uses.

## Acceptance

- Run the acceptance tests of the adapter on both clients, and compare the results and the parameters of each set of codecs with native Orchid on its driver: arrays, dates, JSON `null` and SQL `NULL`, `bytea`, `bigint`, and repeated names of columns.
- Native Orchid on Bun takes `fields` from the first row, so they are empty for a result without rows, name a repeated column once, and throw for positional rows; decide whether to match it.
- A statement text of several statements rejects with `42601` before any of them runs, also without values.
- A caught error of a statement and a deferred constraint that fails at `COMMIT` reject the transaction, and no callback of `afterCommit` runs.
- On an `ExternalConnection` that sends only text parameters, a query with values runs with `nodePostgresCodecs`, and rejects with `bunSqlCodecs`, as [with `postgresJsCodecs`](native-parameters-of-postgres-js-connection.md).
  With native results, every query rejects there before any SQL, also one without values.
- Queries with parameters run in tests that commit with `connectToDatabase`, as on postgres.js.
- A package test installs the packed adapter without postgres.js.
