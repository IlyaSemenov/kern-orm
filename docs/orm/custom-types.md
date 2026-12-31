# Custom Types

To use a PostgreSQL type that kern-orm does not provide, define it by its SQL name with `defineType`.
Its values are the PostgreSQL text representations, and [`transform`](./types#deriving-types) converts them to other values.
Its expressions have only `isNull` and `isNotNull` until [`withOperators`](#operators) adds the operators that PostgreSQL has for the type.
Such a type is used like a built-in one, in tables and in queries.

```ts
import { declareTable, defineType, equalityOperators } from "kern-orm"

const ltree = defineType({ sqlType: "ltree" }).withOperators(equalityOperators)

export const category = declareTable("category", {
  path: ltree,
})
```

## Type parameters

For a type with PostgreSQL type parameters, such as the dimensions of `halfvec` of pgvector, pass `withParameters` a function that formats the SQL type name with them; `with` then accepts the parameters:

```ts
// pgvector writes vectors as "[1,2,3]", which is also their JSON
const halfvec = defineType({ sqlType: "halfvec" })
  .transform({
    decode: text => JSON.parse(text) as number[],
    encode: (value: number[]) => JSON.stringify(value),
  })
  .withParameters((dimensions: number) => `halfvec(${dimensions})`)

export const field = declareTable("form_field", {
  embedding: halfvec.with(1536),
})
```

When the SQL type name alone constrains values, as `char` has length 1, `castType` names the type that [`param`](./types#types-in-queries) casts values to instead, such as `bpchar`.

## Reading values by an expression

PostgreSQL returns the values of some types as text that depends on the session or is hard to decode: the text of `timestamptz` follows the `DateStyle` setting, and a `geometry` of PostGIS comes as hex-encoded binary.
To read the values of a type by a SQL expression instead, pass `read` a function that returns the SQL of the expression for the SQL of a value.
The type then decodes the result of the expression.
The built-in [`timestamptzPortable`](./types#points-in-time-on-any-connection) reads `timestamptz` values this way as strings, and the type below reads them as `Date` values with millisecond precision:

```ts
import { declareTable, defineType, orderingOperators } from "kern-orm"
import * as t from "kern-orm/types"

// Seconds since the epoch read the same with any DateStyle
const epochDate = defineType({
  sqlType: "timestamptz",
  read: value => `extract(epoch from ${value})`,
})
  .transform({
    decode: seconds => new Date(Math.round(Number(seconds) * 1000)),
    encode: (value: Date) => value.toISOString(),
  })
  .withOperators(orderingOperators)

export const job = declareTable("job", {
  id: t.integer.primaryKey(),
  runAt: epochDate,
})

// SELECT extract(epoch from "job"."runAt") AS "runAt" FROM "job" AS "job" ORDER BY "job"."runAt"
const times = await db.job.pluck("runAt").orderBy("runAt")
// times: Date[]
```

Queries select every value of the type that they return by the expression, also in related records and in the fields that a mutation returns.
They filter, sort, and group by the value itself, such as the column, so the expression changes only how a value is read.
[`columnsOf`](./queries/sql-tables#rows-of-tables) selects such a column by the expression too, whereas a statement of SQL text that lists a field of such a type itself must select the expression, such as `extract(epoch from "runAt") AS "runAt"`.

- The expression must be `NULL` for `NULL` and for no other value.
- Include the SQL text of the value exactly once in the returned expression.
- An aggregate other than a count reads its value by the expression of the type of its argument, in the PostgreSQL type of its result, such as the `numeric` average of `integer` values, so the expression must take that type.
  `sum` takes no `smallint` or `integer` type with `read`.
- A `sql` fragment of such a type must return a value of the PostgreSQL type, which the query reads by the expression.
- `array` takes no type with `read`, since the expression does not apply to the elements of an array.

## Operators

Add the operators that PostgreSQL has for the type with `withOperators`, reusing the operator sets of the built-in types:

- `equalityOperators`: `eq`, `ne`, and `in`, for a type with SQL `=`.
- `orderingOperators`: those of `equalityOperators`, and `lt`, `lte`, `gt`, `gte`, and `between`, for an ordered type.
- `textOperators`: `like`, `ilike`, `contains`, `startsWith`, `endsWith`, `icontains`, `istartsWith`, `iendsWith`, `lower`, `upper`, `trim`, `left`, `right`, `substr`, and `length`, for a type of strings.
- `arithmeticOperators`: `add`, `sub`, `mul`, and `div`, for a type of numbers; their results have the type of the expression.
- `exactArithmeticOperators`: those of `arithmeticOperators`, and `mod`, for a type of integers or exact numbers.
- `jsonOperators`: `get`, `getText`, and `isJsonNull`, for a type of `json` values.
- `jsonbOperators`: those of `jsonOperators`, and `contains`, `containedIn`, `hasKey`, `hasAnyKey`, `hasAllKeys`, `set`, and `remove`, for a type of `jsonb` values.
- `vectorOperators`: `l2Distance`, `negativeInnerProduct`, `cosineDistance`, and `l1Distance`, for a vector type of pgvector, such as `halfvec`.

```ts
import { defineType, orderingOperators, textOperators } from "kern-orm"

const citext = defineType({ sqlType: "citext" }).withOperators({
  ...orderingOperators,
  ...textOperators,
})
```

PostgreSQL ignores the case of `citext` in every comparison, also in those of `like` and `contains`.

Operators that match text, such as `like` and `contains`, do not encode a string with the type; to encode it, pass `param(type, text)`.

To add an operator of your own, include a function under the name of the operator in the object passed to `withOperators`.
The function receives the expression the operator is called on and the call arguments, and returns an expression.
An operator replaces an earlier one with the same name.
Build the result with a type, such as `sql(t.boolean)`, so that it can be selected.
`param` encodes a value interpolated into `sql` with the type of an expression.
This example adds a distance operator to `vector`:

```ts
import { declareTable, param, sql } from "kern-orm"
import * as t from "kern-orm/types"

const embedding = t.vector.withOperators({
  isWithin: (self, other: number[], distance: number) =>
    sql(t.boolean)`${self} <-> ${param(self, other)} < ${distance}`,
})

const field = declareTable("form_field", {
  id: t.uuid.primaryKey(),
  embedding: embedding.with(1536),
})

await db.field.where(field => field.embedding.isWithin(query, 0.3)).select("id")
```

An object passed to `where` of a query matches a column with its `eq`, including one that `withOperators` replaced, and accepts the values that `eq` takes:

```ts
const caseless = t.text.withOperators({
  eq: (self, value: string) => sql(t.boolean)`lower(${self}) = lower(${value})`,
})

const form = declareTable("form", {
  name: caseless,
})

// lower(name) = lower($1)
await db.form.where({ name: "Survey" }).select("name")
```

A replaced `eq` receives the value as the object gives it, also on a column of [`transformWithNull`](./types#values-that-stand-for-null), whose conversions apply where the operator binds the value with `param(self, value)`.

## Composite types

To compare a column of a [composite type](https://www.postgresql.org/docs/current/rowtypes.html) with values, define the type with `composite: true`:

```ts
import { declareTable, defineType, orderingOperators } from "kern-orm"
import * as t from "kern-orm/types"

// CREATE TYPE size AS (width integer, height integer)
const size = defineType({ sqlType: "size", composite: true }).withOperators(orderingOperators)

export const field = declareTable("form_field", {
  id: t.uuid.primaryKey(),
  size: size.nullable(),
})

// WHERE "form_field"."size" = $1::size
await db.field.where({ size: "(320,200)" }).select("id")
```

Queries then cast a value that they compare with the column to the type, in operators, object conditions, conditions of relations, `find`, `after`, and `before`.
Name the PostgreSQL schema of a type outside `search_path` in `sqlType`, such as `"app.size"`.

In a `sql` fragment, pass a value with `param`, such as `param(size, "(320,200)")` or, in an operator of your own, `param(self, value)`.
Both cast the value to the type, while `param(self, value)` of any other type adds no cast.

A domain over a composite type needs `composite: true` too.

## Generic operators

To define one operator for several types, such as `betweenSymmetric` for numbers and dates, which takes the bounds of a range in any order, use `defineGenericOperator`.

Types derived with `transform` keep the operators, which work with the values of one of two types:

- An operator defined as a function works with the values of the type it was added to: `isWithin` takes `number[]` on every type derived from `embedding`.
- A generic operator works with the values of the expression it is called on, including those of a derived type, as the built-in operators do.
  The operators of [JSON properties](./queries/operators#json-properties) read the JSON that the column stores, whatever `transform` converts it to.

The signature of a generic operator is an interface extending `OperatorSignature`, whose `method` reads the expression it is called on from `this`:

- `OperandOf<this>` is an operand of the expression: a value it accepts, another expression, or a query of one value;
- `SqlValueOf<this, V>` tells whether the expression or operands `V` can be `NULL`, also for a type of [`transformWithNull`](./types#values-that-stand-for-null), whose values differ from the values it stores;
- `BooleanResult` of it makes the result `boolean | null` when one of them can be `NULL`, like the results of the built-in comparisons;
- `this["T"]` are the values of the expression, `this["I"]` the values it accepts, and `this["O"]` the operators of its type, which a result can have.

```ts
import type { BooleanResult, Expression, OperandOf, OperatorSignature, SqlValueOf } from "kern-orm"
import { declareTable, defineGenericOperator, param, sql } from "kern-orm"
import * as t from "kern-orm/types"

interface BetweenSymmetric extends OperatorSignature {
  method: <Bound1 extends OperandOf<this>, Bound2 extends OperandOf<this>>(
    bound1: Bound1,
    bound2: Bound2,
  ) => Expression<BooleanResult<SqlValueOf<this, Bound1 | Bound2>>>
}

const betweenSymmetric = defineGenericOperator<BetweenSymmetric>(
  (self, bound1, bound2) =>
    sql(t.boolean)`${self} BETWEEN SYMMETRIC ${param(self, bound1)} AND ${param(self, bound2)}`,
)

const job = declareTable("job", {
  priority: t.integer.withOperators({ betweenSymmetric }),
  dueOn: t.date.withOperators({ betweenSymmetric }),
})

await db.job.where(job => job.priority.betweenSymmetric(10, 1)).select("dueOn")
await db.job.where(job => job.dueOn.betweenSymmetric("2026-01-31", "2026-01-01")).select("priority")
```

`ComparisonSignature`, `BetweenSignature`, `InSignature`, `PatternSignature`, and `ArithmeticSignature` are the signatures of the built-in operators, such as `lt`, `between`, `in`, `like`, and `add`.
When exporting a bound operator from a library, such as `column.eq.bind(column)`, its inferred declaration keeps the operand and result types of the column.
The second type argument of `defineGenericOperator` restricts the types it can be added to, such as `AnyExpression<string | null>` for the types of strings.

## Types defined without the ORM

To give operators to a type defined without the ORM, such as in a package of a PostgreSQL extension that works with kern-db alone, pass it to `defineType` of `kern-orm` and add its operators with `withOperators`:

```ts
import { declareTable, defineType, equalityOperators } from "kern-orm"

import { halfvec as dbHalfvec } from "./db-types"

const halfvec = defineType(dbHalfvec).withOperators(equalityOperators)

export const field = declareTable("form_field", {
  embedding: halfvec.with(1536),
})
```

A type defined without the ORM has the same `transform`, `nullable`, `of`, and `withParameters`, but no operators.
Pass it to `defineType` before calling `transformWithNull` on the defined type, whose expressions then [work with the stored values](./types#conditions-and-expressions).
To define one, import `defineType` from `kern-orm/db` and follow [Custom Types](../database/custom-types) of kern-db.
`kern-orm/db/types` exports such types for the built-in types, under the names of `kern-orm/types`.
