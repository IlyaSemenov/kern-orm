# Types

Pass a type from `kern-db/types` to `select`, `get`, or `pluck` to decode the values of a column, and to `param` to pass a value as a parameter: the type sets the PostgreSQL type and the JavaScript values that statements return and accept.

```ts
import { param } from "kern-db"
import * as t from "kern-db/types"

const fields =
  await database.query`SELECT id, label, hint FROM form_field WHERE form_id = ${formId}`.select({
    id: t.uuid,
    label: t.text,
    hint: t.text.nullable(),
  })
// fields: { id: string; label: string; hint: string | null }[]

await database.query`UPDATE form SET tags = ${param(t.array(t.text), tags)} WHERE id = ${formId}`
```

Import all types as a namespace, or individual types by name:

```ts
import * as t from "kern-db/types"
import { text, uuid } from "kern-db/types"
```

Types are immutable, so you can share them across statements and modules.

## Built-in types

Types are named after PostgreSQL types.
A value without an exact JavaScript counterpart is a string, so that no precision or time zone is lost.

- `smallint`, `integer`, `real`, `doublePrecision`: `number`.
- `bigint`: `bigint`; accepts `number` too.
- `numeric`: decimal `string`, such as `"12.50"`; accepts `number` and `bigint` too.
- `text`, `varchar`: `string`.
- `char`: `string` padded with spaces to the length.
- `boolean`: `boolean`.
- `uuid`: `string`.
- `bytea`: `Uint8Array`.
- `timestamptz`: point in time as a UTC ISO 8601 `string` with microseconds, such as `"2026-01-15T07:00:00.123456Z"`; accepts `Date` too.
- `timestamptzPortable`: the values of `timestamptz`, read with any session settings; see [Points in time on any connection](#points-in-time-on-any-connection).
- `timestamp`: date and time without a time zone as an ISO 8601 `string`, such as `"2026-01-15T10:00:00.000000"`.
- `date`: `string`, such as `"2026-01-15"`.
- `time`: `string`, such as `"10:00:00.000000"`.
- `interval`: `string` in the PostgreSQL output format, such as `"1 day 02:00:00"`.
- `json`, `jsonb`: `unknown`; declare the shape of the values with [`of`](#narrowing-values), such as `jsonb.of<{ choices: string[] }>()`.
  Store a missing value as `NULL` in a column that can be `NULL` rather than as a JSON `null` value.
  A parameter passes `null` as `NULL`, and a JSON `null` value reads as `null` too.
  Numbers inside JSON are JavaScript numbers, so store a number with more than 15 digits, such as an external ID, as a string.
- `jsonWithJsonNull`, `jsonbWithJsonNull`: `json` and `jsonb` values in which a top-level JSON `null` value is `jsonNull`, apart from `null` of `NULL`; see [JSON `null` values](#json-null-values).
- `inet`, `cidr`: `string`, such as `"192.168.0.1"` and `"10.0.0.0/8"`.
- `vector`: `number[]`, for the `vector` type of the [pgvector](https://github.com/pgvector/pgvector) extension.
- `array(element)`: one-dimensional array of the element values, such as `array(text)`; the elements of a custom type must be separated by commas in PostgreSQL, as those of all built-in types are.
- `enum(name, values)`: one of `values`, for an existing PostgreSQL enum `name`; name the schema of an enum that `search_path` does not find, such as `"app.form_status"`.

Date and time strings have a fixed format, so comparing them as strings orders them chronologically.

Give a string that you pass as a `timestamptz` an offset, such as `Z` or `+02:00`: PostgreSQL reads a string without a time zone in the `TimeZone` of the session.

::: details Infinity and NaN
- `date`, `timestamp`, and `timestamptz` return the infinite values of PostgreSQL as `"infinity"` and `"-infinity"`.
- `real` and `doublePrecision` return `Infinity`, `-Infinity`, and `NaN` as numbers.
- `numeric` returns them as the strings `"Infinity"`, `"-Infinity"`, and `"NaN"`.

The types accept the same values.

`new Date("infinity")` is an invalid date, so compare a value that can be infinite with the string before you convert it:

```ts
const closesAt = await database.query`SELECT closes_at FROM form WHERE id = ${formId}`.get(
  t.timestamptz,
)
// undefined for a form that never closes
const closingDate = closesAt === "infinity" ? undefined : new Date(closesAt)
```

:::

::: details Years outside 1 to 9999
These years are written as in `Date.toISOString`: `+010000` for 10000, and `0000` for 1 BC, `-000001` for 2 BC, and so on.
Such strings do not sort chronologically.
:::

### Connection settings

kern-db expects the default `DateStyle` (`ISO`), `IntervalStyle` (`postgres`), `extra_float_digits` (`1`), and `bytea_output` (`hex`) settings.
Another `DateStyle` or `bytea_output` makes dates and binary values fail to decode, while another `IntervalStyle` changes the format of `interval` strings, and an `extra_float_digits` of 0 or less rounds `real` and `doublePrecision` values, without an error.
If the database or the role sets other values, set the defaults in the connection options of the client, which take precedence:

::: code-group

```ts [postgres.js]
postgres(process.env.DATABASE_URL!, {
  connection: {
    DateStyle: "ISO",
    IntervalStyle: "postgres",
    extra_float_digits: 1,
    bytea_output: "hex",
  },
})
```

```ts [node-postgres]
new Pool({
  connectionString: process.env.DATABASE_URL,
  options: "-c DateStyle=ISO -c IntervalStyle=postgres -c extra_float_digits=1 -c bytea_output=hex",
})
```

```ts [Bun SQL]
new SQL(process.env.DATABASE_URL!, {
  prepare: false,
  connection: {
    DateStyle: "ISO",
    IntervalStyle: "postgres",
    extra_float_digits: 1,
    bytea_output: "hex",
  },
})
```

:::

`timestamptz` decodes fastest in a session whose `TimeZone` is `UTC`, where its values have no offset to convert.
If the SQL of the application does not depend on the time zone of the session, such as through `now()::date` or `date_trunc('day', created_at)`, set `TimeZone` to `UTC` in the connection options of the client, as shown above for `DateStyle`.

A library that runs on the connections of an application, whose settings it does not choose, can read points in time with [`timestamptzPortable`](#points-in-time-on-any-connection) instead, and `date`, `timestamp`, and `bytea` values by a [read expression](./custom-types#reading-values-by-an-expression) of a type of its own.

## Points in time on any connection

Code that runs on connections whose settings it does not choose, such as a library on the pool of an application, can read `timestamptz` values with `timestamptzPortable`.
It returns and accepts the strings of `timestamptz`, which PostgreSQL writes by an expression that does not depend on the `DateStyle` and `TimeZone` settings of the session.
Pass a string that one statement returns to `param` in another, under any `DateStyle`, and it binds the same instant, with microseconds.

Select the value by `(to_jsonb(value AT TIME ZONE INTERVAL '00:00') #>> '{}')`, and pass it back with `param`:

```ts
const runAt = await database.query`
  SELECT (to_jsonb(run_at AT TIME ZONE INTERVAL '00:00') #>> '{}') FROM job WHERE id = ${jobId}
`.get(t.timestamptzPortable)
// runAt: string, such as "2026-01-15T07:00:00.123456Z"

await database.query`UPDATE job SET run_at = ${param(t.timestamptzPortable, runAt)} WHERE id = ${nextJobId}`
```

`get(t.timestamptzPortable)` decodes whatever field the statement selects, without applying the expression itself.
[`createSqlColumns`](./query-builders#columns-of-your-tables) selects a column of `timestamptzPortable` by the expression itself.
Filter and sort by the column itself rather than by the expression, which keeps the comparison of instants and the indexes of the column.

Use `timestamptz` wherever the application can set `DateStyle` to `ISO`: each value of `timestamptzPortable` costs PostgreSQL more to return.

## Nullable values

For a column that can be `NULL`, use `.nullable()`, which adds `null` to the values of the type: statements return `null` for `NULL`, and `param` passes `null` as `NULL`.

```ts
const hints = await database.query`SELECT hint FROM form_field`.pluck(t.text.nullable())
// hints: (string | null)[]
```

In an array, it applies to the level it is called on: `array(text.nullable())` allows `NULL` elements, and `array(text).nullable()` allows a `NULL` array.

To store another value of the application as `NULL`, such as an empty string of a form, or to read `NULL` as another value, see [Values that stand for `NULL`](#values-that-stand-for-null).

## Narrowing values

To type a column whose values are a union, such as the type of a form field that a `CHECK` constraint limits, narrow its type with `of`:

```ts
type FieldType = "text" | "email" | "choice"

const fieldType = t.text.of<FieldType>()

const fieldTypes = await database.query`SELECT type FROM form_field`.pluck(fieldType)
// fieldTypes: FieldType[]

await database.query`UPDATE form_field SET type = ${param(fieldType, "email")} WHERE id = ${fieldId}`
```

Statements return these values, and `param` accepts only them.
`of` also declares the shape of JSON values, such as `t.jsonb.of<{ choices: string[] }>()`.

The values are not validated at runtime, so constrain them in the database, such as with `CHECK (type IN ('text', 'email', 'choice'))`.
For a PostgreSQL enum, use `enum(name, values)` instead.

## Deriving types

To work with values in another representation, such as `Date` or `Decimal`, derive a type with `transform`; it keeps the SQL type and nullability.
`decode` receives the values of the type, and `encode` returns values that the type accepts; without `encode`, the new type accepts the same values as the type, such as a `Date` for `timestamptz`.
`decode` cannot return `null`: it stands for `NULL`, which [`nullable`](#nullable-values) adds.
`decode` is not called for `NULL`, nor `encode` for `null`; to convert these, or to read another value as `null`, use [`transformWithNull`](#values-that-stand-for-null).

Every method of a type returns a type that keeps the changes made before it and leaves the type that it is called on as it is, so a derived type can be shared and refined further where it is used, such as `decimal` below; only a type of [`transformWithNull`](#values-that-stand-for-null) takes no further `transform`, `of`, or `nullable`:

```ts
import * as t from "kern-db/types"

// timestamptz values as Date, which keeps milliseconds and loses the microseconds;
// timestamptz accepts Date, so no encode is needed
const timestamptzDate = t.timestamptz.transform({ decode: value => new Date(value) })

// numeric values as Decimal, which keeps their precision
const decimal = t.numeric.transform({
  decode: value => new Decimal(value),
  encode: (value: Decimal) => value.toString(),
})

const products =
  await database.query`SELECT price, weight, created_at AS "createdAt" FROM product`.select({
    price: decimal,
    weight: decimal.nullable(),
    createdAt: timestamptzDate,
  })
// products: { price: Decimal; weight: Decimal | null; createdAt: Date }[]

await database.query`UPDATE product SET price = ${param(decimal, price)} WHERE id = ${productId}`
```

## Values that stand for `NULL`

When the application has another value for a missing one than the database, such as an empty string of a form for `NULL`, convert the values of the type with `transformWithNull`:

```ts
import { param } from "kern-db"
import * as t from "kern-db/types"

// "" is stored as NULL, and NULL is read as ""
const description = t.text.nullable().transformWithNull({
  decodeNull: () => "",
  encode: (value: string) => (value === "" ? null : value),
})
// "" is stored as NULL, and NULL is read as null
const deadline = t.date.nullable().transformWithNull({
  encode: (value: string) => (value === "" ? null : value),
})
// a column that is not nullable: null is stored as "", and "" is read as null
const slug = t.varchar.transformWithNull({
  decode: value => (value === "" ? null : value),
  encodeNull: () => "",
})

// SET description = NULL, deadline = NULL, slug = ''
await database.query`
  UPDATE form
  SET description = ${param(description, "")}, deadline = ${param(deadline, "")}, slug = ${param(slug, null)}
  WHERE id = ${formId}
`

const settings =
  await database.query`SELECT description, deadline, slug FROM form WHERE id = ${formId}`
    .select({
      description,
      deadline,
      slug,
    })
    .take()
// settings: { description: string; deadline: string | null; slug: string | null }
// { description: "", deadline: null, slug: null }
```

Each function converts one case; without it, the values of that case are converted as the type converts them:

- `decode` converts a value read other than `NULL`, and may return `null`; without it, statements return the values of the type.
- `decodeNull` returns the value read for `NULL`, also for a `NULL` element of an array of the type; without it, `NULL` is read as `null`.
  Each `NULL` calls it, so it can return a new object each time.
- `encode` converts a value other than `null` that `param` passes to a value of the type before it; without it, the type takes the values of the type before it, such as a `Date` for `timestamptz`.
  If the type before it is nullable, `encode` can also return `null`, which passes `NULL`.
  Its parameter sets the values that the type takes, which may be more or fewer than those of the type before it.
- `encodeNull` returns a value of the type before it, other than `null` and `undefined`, that `param` passes for `null` instead of `NULL`; without it, `null` passes `NULL`, and a type that is not nullable does not take `null`.

`null` calls only `encodeNull`, also when `encode` passes `NULL` for another value.
The functions must return synchronously, since statements do not wait for a Promise.
Call `transformWithNull` after `of`, `transform`, and `nullable`: the type that it creates takes no further change of its values, while `with` keeps its conversions.

## JSON `null` values

A `json` or `jsonb` type reads a JSON `null` value as `null`, as it reads `NULL`, and `param` passes `null` as `NULL`.
To tell them apart, use `jsonbWithJsonNull`, or `jsonWithJsonNull` for `json` values: statements return a JSON `null` value as `jsonNull` and `param` takes it the same way, while `null` stays `NULL`:

```ts
import type { JsonNull } from "kern-db"
import { jsonNull, param } from "kern-db"
import * as t from "kern-db/types"

type Payload = { url?: string | null }

const payloadType = t.jsonbWithJsonNull.of<Payload | JsonNull>()

const payloads = await database.query`SELECT payload FROM job`.pluck(payloadType.nullable())
// payloads: (Payload | JsonNull | null)[], with jsonNull for a JSON null value and null for NULL

await database.query`INSERT INTO job (payload) VALUES (${param(payloadType, jsonNull)})`
const ids =
  await database.query`SELECT id FROM job WHERE payload = ${param(payloadType, jsonNull)}`.pluck(
    t.uuid,
  )
// ids of the jobs whose payload is a JSON null value
```

Include `JsonNull` in the shape that `of` declares, beside the other values.

- Only a JSON `null` value that is the whole value is `jsonNull`: a `null` inside a value, such as `{ url: null }`, stays `null`.
  Write `null` inside a value too: `jsonNull` there is lost, as `{ url: jsonNull }` is written as `{}`.
- Only `jsonNull` writes a JSON `null` value: these types reject another value that JSON writes as `null`, such as `NaN`.

PostgreSQL has no `=` for `json`, so find the JSON `null` values of a `json` column with `json_typeof(payload) = 'null'` rather than by comparing with a parameter.

`jsonNull` is a symbol, which neither JSON nor structured cloning carries.
`JSON.stringify` leaves out a key whose value is `jsonNull`, writes `jsonNull` in an array as `null`, and returns `undefined` for `jsonNull` itself, and `structuredClone` and a message to a worker throw for a value that has it.
Convert it where a result leaves the application, to values that the receiver tells apart.
In a record sent as JSON, `null` for a JSON `null` value and `undefined` for `NULL` do, since JSON leaves out a key of `undefined`.
A value alone and the values of an array, such as of `pluck`, have no key to leave out: JSON writes `undefined` in an array as `null` too, so convert them to values that JSON carries and that the type cannot hold, such as a string of your own for a type of objects.
For a type of any JSON value, wrap each value, such as in `["value", payload]`, `["json-null"]`, and `["sql-null"]`.

### JSON `null` as `null`

To read a JSON `null` value as `null`, read `NULL` as another value with `decodeNull` of [`transformWithNull`](#values-that-stand-for-null), such as `undefined`:

```ts
import * as t from "kern-db/types"

const payloadType = t.jsonb.nullable().transformWithNull({ decodeNull: () => undefined })

const payloads = await database.query`SELECT payload FROM job`.pluck(payloadType)
// undefined for NULL, and null for a JSON null value
```

With `undefined` for `NULL`, `get` of a column gives `undefined` both for `NULL` and, with `optional`, for a missing row; select the column in a record with `select` to tell them apart.

`param` of this type passes `null` as `NULL`.
To write a value that may be a JSON `null` value, use [`jsonbWithJsonNull`](#json-null-values), or pass its JSON text and cast it:

```ts
await database.query`INSERT INTO job (payload) VALUES (${JSON.stringify(payload)}::jsonb)`
```

To write and match a JSON `null` value as `null` too, give `NULL` a value of your own, such as a symbol, and convert both with `transformWithNull`:

```ts
import type { JsonNull } from "kern-db"
import { jsonNull, param } from "kern-db"
import * as t from "kern-db/types"

export const noPayload = Symbol("no payload")

const payloadType = t.jsonbWithJsonNull
  .of<Payload | JsonNull>()
  .nullable()
  .transformWithNull({
    decode: value => (value === jsonNull ? null : value),
    decodeNull: (): typeof noPayload => noPayload,
    encode: (value: Payload | typeof noPayload) => (value === noPayload ? null : value),
    encodeNull: () => jsonNull,
  })

// a JSON null value, and NULL
await database.query`INSERT INTO job (payload) VALUES (${param(payloadType, null)}), (${param(payloadType, noPayload)})`

const payloads = await database.query`SELECT payload FROM job`.pluck(payloadType)
// null for a JSON null value, and noPayload for NULL
```

`null` calls only `encodeNull`, so it stays a JSON `null` value although `encode` passes `NULL` for `noPayload`.
Annotate the result of `decodeNull` with the type of the symbol, which TypeScript otherwise widens to `symbol`.
A symbol, as `jsonNull`, is carried by neither JSON nor structured cloning, so convert it where a result leaves the application.

## Type parameters

Pass PostgreSQL type parameters with `with`, such as `t.varchar.with(255)` for `varchar(255)` or `t.numeric.with(10, 2)` for `numeric(10,2)`.
They change only the SQL type name of the type: it reads and writes the same values, and `param` casts a value to the type without them, such as `$1::numeric`, so that their precision, scale, or length do not constrain the value.

These types take parameters:

- `numeric.with(precision, scale?)`.
- `varchar.with(length)` and `char.with(length)`; `char` alone has length 1, as in PostgreSQL.
- `timestamptz.with(precision)`, `timestamptzPortable.with(precision)`, `timestamp.with(precision)`, and `time.with(precision)`.
- `vector.with(dimensions)`.

## Custom types

For a PostgreSQL type that kern-db does not provide, such as `ltree` from an extension, define it with `defineType`; see [Custom Types](./custom-types).
