# Operators

Columns and other expressions have the operators of their type.
Call them in the callback of a query to build a condition or compute a value:

```ts
await db.form.where(form => form.name.ilike("draft%")).select("id")

const forms = await db.form.select(form => ({
  id: form.id,
  isUntitled: form.name.eq("Untitled"),
}))
// forms: { id: string; isUntitled: boolean }[]
```

Operators by type:

- every type: `isNull` and `isNotNull`;
- types with SQL `=`, which are every built-in type except `json`, `jsonWithJsonNull`, and arrays of them: `eq`, `ne`, and `in`;
- ordered types, which are numbers, text, `uuid`, dates, times, intervals, `inet`, `cidr`, and enums: `lt`, `lte`, `gt`, `gte`, and `between`;
- `text`, `varchar`, and `char`: `like`, `ilike`, `contains`, `startsWith`, `endsWith`, `icontains`, `istartsWith`, `iendsWith`, `lower`, `upper`, `trim`, `left`, `right`, `substr`, and `length`;
- numbers: `add`, `sub`, `mul`, and `div`, and for integers and `numeric` also `mod`;
- `vector`: `l2Distance`, `negativeInnerProduct`, `cosineDistance`, and `l1Distance`.

The result of an operator has the operators of its own type, so you can chain them:

```ts
await db.form.where(form => form.name.lower().like("draft%")).select("id")

await db.form.where(form => form.name.trim().length().gt(100)).select("id")
```

## Testing for NULL

To match only `NULL` values, call `isNull()` on the column or expression.
To exclude `NULL` values, call `isNotNull()`.

```ts
await db.field.where(field => field.hint.isNull()).select("id")
await db.field.where(field => field.hint.isNotNull()).select("id")
```

These tests compile to `IS NULL` and `IS NOT NULL` and always return a Boolean.
Passing `null` to a comparison such as `eq` or `ne` cannot test for `NULL`.

Filtering with `isNotNull()` does not change the type of the column.
To keep `null` out of the result type, use [`assumeNotNull(column)`](./expressions#values-that-are-never-null) in the callback of `select`, `pluck`, or `get`.

## Ranges

To match the values within two bounds, both included, call `between`:

```ts
await db.field.where(field => field.position.between(1, 10)).select("id")
```

A range whose first bound is greater than the second matches nothing.

To match the points in time of a day or a month, call `gte` and `lt` instead, since `between` would also include the start of the next one:

```ts
import { and } from "kern-orm"

await db.submission
  .where(submission =>
    and(
      submission.createdAt.gte("2026-01-01T00:00:00Z"),
      submission.createdAt.lt("2026-02-01T00:00:00Z"),
    ),
  )
  .select("id")
```

## Searching text

To find the records whose text contains what a user typed, call `icontains`:

```ts
await db.form.where(form => form.name.icontains(search)).select("id", "name")
```

It ignores case; to match it, call `contains`.
To look only at the beginning or the end of the text, call `startsWith` or `endsWith`, or `istartsWith` or `iendsWith` to ignore case.

These operators search for the text as it is, so `%`, `_`, and `\` have no special meaning.
An empty string matches every value other than `NULL`.

To write a pattern with the wildcards `%` and `_`, call `like`, or `ilike` to ignore case:

```ts
await db.form.where(form => form.name.ilike("draft%2026")).select("id")
```

Do not put text from a user into such a pattern, since its `%` and `_` would match any characters.

## Parts of text

Call `left` and `right` to take the first or the last characters of text, such as to filter by the first letter of a name:

```ts
await db.form.where(form => form.name.left(1).upper().eq("D")).select("id")
```

Call `substr(start, count)` to take up to `count` characters starting at the position `start`, counted from 1.
Omit `count` to take the rest of the text, such as the name after the prefix `Draft: `:

```ts
const drafts = await db.form
  .where(form => form.name.like("Draft: %"))
  .select(form => ({
    id: form.id,
    title: form.name.substr(8),
  }))
// drafts: { id: string; title: string }[]
```

Pass an integer as a count or a position, or an expression or a query of one value of the PostgreSQL type `integer`.
A negative count of `left` or `right` takes all but the last or the first characters, such as `left(-1)`, which drops the last one.

## Arithmetic

Call `add`, `sub`, `mul`, `div`, and `mod` to compute a number, such as the number of a field counted from one:

```ts
const fields = await db.field.where({ formId }).select(field => ({
  id: field.id,
  number: field.position.add(1),
}))
// fields: { id: string; number: number }[]

await db.field.where(field => field.position.mod(2).eq(0)).select("id")
```

The result has the type of the column or expression you call the operator on.
The operator takes an operand of the values of that type: a number for `integer`, a `bigint` or a number for `bigint`, and a string or a number for `numeric`.
PostgreSQL computes it as for the SQL operators `+`, `-`, `*`, `/`, and `%`, so dividing an integer by an integer drops the fraction: call `div` on a column of `numeric` or `doublePrecision` for a fractional quotient.
The result is read by the type you call the operator on, so call it on the wider type, such as on a `doublePrecision` column beside an `integer` one.
To add an `integer` column to a `bigint` column, wrap the `integer` operand in a [`sql` fragment](./sql-fragments) of the wider type, as in ``total.add(sql(t.bigint)`${quantity}`)``.

To increment a column, see [Updating](./mutations#updating).

## Vector distances

To find the documents most similar to an embedding, sort by the distance of a `vector` column to it:

```ts
const documents = await db.document
  .orderBy(document => document.embedding.cosineDistance(embedding))
  .limit(5)
  .select("id", "title")
```

The distances are those of pgvector, as `number`:

- `l2Distance`: Euclidean distance, `<->`;
- `negativeInnerProduct`: inner product with the sign changed, `<#>`, so that the largest inner product comes first in ascending order;
- `cosineDistance`: cosine distance, `<=>`;
- `l1Distance`: taxicab distance, `<+>`.

They compile to these operators, so a query that sorts by a distance in ascending order with `limit` can use an HNSW or IVFFlat index of pgvector for the column with the operator class of that distance, such as `vector_cosine_ops` for `cosineDistance`.

A distance has the operators of numbers, so compare it to keep only the documents within a distance:

```ts
await db.document
  .where(document => document.embedding.cosineDistance(embedding).lt(0.3))
  .select("id")
```

## Beyond the operators

For a condition or a value that operators do not cover, write a [`sql` fragment](./sql-fragments).
To add an operator to a type, see [Custom types](../custom-types#operators).
