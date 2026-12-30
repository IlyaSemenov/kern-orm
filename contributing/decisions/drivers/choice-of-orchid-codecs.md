# Required choice of the codecs of Orchid queries

An application moves to `createOrchidInterop` from `orchid-orm/postgres-js` or `orchid-orm/node-postgres`, while the pool of the adapter is postgres.js.
`pg` serializes a parameter by its JavaScript type, and postgres.js by the type that PostgreSQL resolves for it, so the JSON text of an object in a `::jsonb` parameter of SQL text is an object over node-postgres and a JSON string over postgres.js.
Orchid itself builds other queries for each driver: over node-postgres, it encodes the values of JSON operators before the driver gets them, and those of JSON columns by the `schemaConfig` of their tables.
A query with the wrong conversion can change its meaning without an error, such as a condition of an access policy.

The conversion of values is therefore a choice apart from the client of the pool: the required `codecs` option takes `postgresJsCodecs()` or `nodePostgresCodecs()`.
The factories have the same shape and an entry point each under `codecs/`, such as `@kern-orm/orchid-interop/codecs/node-postgres`, and neither is the default.
`postgresJsCodecs` leaves the conversion to the [client that runs the statement](orchid-codecs.md).
`nodePostgresCodecs` serializes with `prepareValue` of `pg` and parses with its parsers, so its statements have only text parameters, as those of kern-orm, and need neither the [native parameters](native-parameters.md) of a driver nor its client.

## Default codecs

The codecs of postgres.js as the default would keep the calls of applications that came from `orchid-orm/postgres-js`.
An application that came from node-postgres and missed the option would run with changed conditions and stored values, and only a warning in the guide would tell it.
A required option costs each application an import and the option, and TypeScript or an error before the pool opens tells of a missing choice.
A wrong choice can still go unnoticed.

## Detecting the codecs

The `schemaConfig` of the tables does not tell the former driver: Orchid compiles a fragment of SQL to the same text and values with either, and `$query` needs no table.
The same string can be JSON text or a JSON value of the type string, so the value does not tell it either.

## Names of modes

`codecs: "postgres-js" | "node-postgres"` would need no import in the application.
The package would load `pg` by a dynamic import, which a bundler may resolve also in an application without it, and the parsers of `pg` would need another option, which has no meaning for postgres.js.
A name for one choice and a function for the other would make the first look like the default.

## A separate `createOrchidInterop` for each former driver

An entry point with its own `createOrchidInterop` for each former driver would follow the entry points of Orchid.
It would suggest a pool of node-postgres, whose options `connection` does not take, and an automatic import could choose the wrong one of two functions with one name.

## Entry points outside `codecs/`

`@kern-orm/orchid-interop/node-postgres` would be shorter, but such a name means the client of the pool in kern-db and Orchid, while the pool of the adapter stays on postgres.js.
The client of a pool is another choice with entry points of its own: a second client, such as [Bun SQL](../../../backlog/orchid-on-bun-sql.md#package), gets a `driver` option and entry points under `drivers/`, so that both choices look alike and `createOrchidInterop` stays one function.
The root entry point does not export the factories, since that of node-postgres imports `pg`, which other applications do not install.

## Codecs that applications define

`OrchidCodecs` keeps its definition under a symbol that the package does not export.
A public interface would let an application write its own codecs, but would make the driver adapter of Orchid and the way in which the adapter runs statements a contract, and an application could combine a serializer with metadata of another driver.
Parsers, which applications do replace, are an option of `nodePostgresCodecs`.

## Casts in the queries of the application

`${json}::text::jsonb` makes postgres.js send the string as it is, and needs nothing from the adapter.
The application would have to find every such parameter, and one that it misses stores or compares a wrong value without an error.

## Sharing the conversion with the Knex adapter

`encodeBindings` of `@kern-orm/knex-interop` and `nodePostgresCodecs` both call `prepareValue` of `pg` and turn buffers into the text of a `bytea`.
The two packages share no dependency that could hold the function: kern-db would have to add it to its public API and be released before both adapters could require that version.
The function is a short loop, and the tests of each package compare it with native `pg`, so each package has its own.
Share it when the conversion grows, such as with a type that `pg` sends in the binary format.
