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
- `json` and `jsonb`: `get`, `getText`, and `isJsonNull`, and for `jsonb` also `contains`, `set`, and `remove`;
- numbers: `add`, `sub`, `mul`, and `div`, and for integers and `numeric` also `mod`;
- `vector`: `l2Distance`, `negativeInnerProduct`, `cosineDistance`, and `l1Distance`.

The result of an operator has the operators of its own type, so you can chain them:

```ts
await db.form.where(form => form.name.lower().like("draft%")).select("id")

await db.form.where(form => form.name.trim().length().gt(100)).select("id")
```

## Testing for NULL

To match `NULL` values, call `isNull()` on the column or expression.
To exclude `NULL` values, call `isNotNull()`.

```ts
await db.field.where(field => field.hint.isNull()).select("id")
await db.field.where(field => field.hint.isNotNull()).select("id")
```

These tests compile to `IS NULL` and `IS NOT NULL` and always return a Boolean.
Passing `null` to a comparison such as `eq` or `ne` cannot test for `NULL`.

Filtering with `isNotNull()` does not change the type of the column.
To keep `null` out of the result type, use [`assumeNotNull(column)`](./expressions#values-that-are-never-null) in the callback of `select`, `pluck`, or `get`.

### Columns of composite types

On a column of a composite type, these tests read its fields: `isNull()` also holds for a value whose fields are all `NULL`, and `isNotNull()` does not hold for a value with a `NULL` field.
To find only the records where the column itself is `NULL`, use an [object condition](./filtering).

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
To add an `integer` column to a `bigint` column, convert the `integer` operand to the wider type with [`cast`](./expressions#converting-to-another-type), as in `total.add(cast(quantity, t.bigint))`.

To increment a column, see [Updating](./mutations#updating).

## JSON properties

To filter by a property of a JSON column or to select it, declare the shape of the values with [`of`](../types#narrowing-values) and call `getText` or `get` with the key:

```ts
type FieldConfig =
  | { kind: "text"; placeholder?: string | null }
  | { kind: "choice"; choices: string[]; settings: { multiple: boolean; limit: number } }

const field = declareTable("form_field", {
  id: t.uuid.primaryKey(),
  config: t.jsonb.of<FieldConfig>(),
})

const fields = await db.field
  .where(field => field.config.getText("kind").eq("choice"))
  .select(field => ({
    id: field.id,
    firstChoice: field.config.get("choices").getText(0),
    settings: field.config.get("settings"),
  }))
// fields: {
//   id: string
//   firstChoice: string | null
//   settings: { multiple: boolean; limit: number } | null
// }[]
```

- `getText` gives the value as text, with the operators of text.
  Call it for strings.
- `get` gives the value as JSON, so call it for objects, arrays, numbers, and Boolean values, and to read a property of a property.

Pass a string as a key of an object, and an integer as an index of an array, counted from 0, or from the end when it is negative.

The shape is not checked in the database, so both give `null` for a missing key, even if the shape requires it.
They give `null` for a JSON `null` value too, so `isNull()` and `coalesce` treat it as a missing one:

```ts
import { coalesce } from "kern-orm"

const placeholders = await db.field.pluck(field =>
  coalesce(field.config.getText("placeholder"), "Your answer"),
)
// placeholders: string[]
```

To match a number or a Boolean value of a `jsonb` column, compare the result of `get`, also with `true`:

```ts
await db.field.where(field => field.config.get("settings").get("multiple").eq(true)).select("id")
```

To compare numbers with `gt` or to compute with them, convert the text with [`cast`](./expressions#converting-to-another-type):

```ts
import { cast } from "kern-orm"
import * as t from "kern-orm/types"

await db.field
  .where(field => cast(field.config.get("settings").getText("limit"), t.integer).gt(3))
  .select("id")
```

Convert the text of `getText` rather than the result of `get`: PostgreSQL rounds a `jsonb` number to an integer, and does not convert `json` to numbers.

### Matching a part of a value

To match several properties of a `jsonb` column at once, or elements of an array in any order, call `contains` with a part of the value:

```ts
await db.field
  .where(field => field.config.contains({ choices: ["Yes", "No"], settings: { multiple: false } }))
  .select("id")
```

It is the SQL `@>`, so an empty object or array in the part matches any object or array there.
A property of `undefined` throws, so that a value missing by mistake does not match more records.

To find the values that have nothing beyond a given one, call `containedIn` with a whole value of the shape, such as with the choices that a field may have:

```ts
await db.field
  .where(field => field.config.get("choices").containedIn(["Yes", "No", "Maybe"]))
  .select("id")
```

It is the SQL `<@`, so a field without some of these choices matches, and one with an empty array too.

### Testing keys

To find the records whose object has a key, whatever its value, call `hasKey`, and for several keys `hasAnyKey` or `hasAllKeys`:

```ts
await db.field.where(field => field.config.hasKey("placeholder")).select("id")
await db.field.where(field => field.config.hasAllKeys(["choices", "settings"])).select("id")
```

- A key of a JSON `null` value counts, unlike in `get("placeholder").isNotNull()`.
- They test the keys of the object itself, so for a nested object call them on the result of `get`, such as `field.config.get("settings").hasKey("limit")`.
- To find an array with a string, call `contains(["Yes"])`.
  In a column without a declared shape, the tests of keys are also `true` for an array with a string equal to the key, and for such a string itself.
- For an empty list of keys, `hasAnyKey` is `false` and `hasAllKeys` is `true`.
- For a column that is `NULL` or a missing property, all three are `null`, also with an empty list.

### Changing a property

To change one property of a `jsonb` column rather than write the whole value, call `set` with its key in the callback of [`update`](./mutations#updating).
Pass the keys of a nested property as an array, from the outside in:

```ts
await db.field.find(fieldId).update(field => ({
  config: field.config.set(["settings", "limit"], 5),
}))
```

To delete an optional property, a key of a record, or an element of an array, call `remove`:

```ts
await db.field.find(fieldId).update(field => ({
  config: field.config.remove("placeholder"),
}))
```

Two transactions that change separate properties of one record at once, such as `limit` and `multiple` of the settings, keep both changes at the default isolation level, while writing back a whole value that each has read may lose one of them.

- `set` adds the last key when it is missing, but not the objects before it: without `settings`, or when it is `null`, the example of `limit` changes nothing.
  So a field of the kind `text` stays as it is.
- When the shape is a union, the last key must be one that every member has, so `set` does not take `choices` here, which a text field lacks.
  The value must fit every member with the key, so `set` does not take another `kind`.
  To turn a value into another member of the union, write the whole value.
- `set` takes `null` as a JSON `null` value, where the shape has it, and plain values only.
  For a SQL expression, write `jsonb_set` in a [`sql` fragment](./sql-fragments).
- An index of an array counts as in `get`.
  When the path ends in an index out of the range of the array, `set` adds the value at the nearer end, and `remove` changes nothing.
- For a column without a declared shape, `"0"` and `0` are the same step of a path, unlike in `get`: an index in an array, and a key in an object.
  PostgreSQL rejects the statement when a string that is not an integer leads into an array.
- A column that is `NULL` stays `NULL`, and so does a property that you change after `get`, when it is missing or a JSON `null` value.
  To start from a value, call `set` on [`coalesce`](./expressions#replacing-null) of the column, such as `coalesce(form.options, {}).set("color", "red")`.
- PostgreSQL rejects the statement when the whole value of the column is a JSON `null` value, a string, a number, or a Boolean value, so filter such records out.

Both return an expression of the type of the column, so you can chain them, and select the changed value without storing it.

### Indexes of properties

PostgreSQL uses an index of the same expression for `getText`, `contains`, and the tests of keys, such as these for `getText("kind")` and `get("choices").contains(["Yes"])`:

```sql
CREATE INDEX ON form_field ((config ->> 'kind'));
CREATE INDEX ON form_field USING gin ((config -> 'choices'));
```

A GIN index of the whole column, `USING gin (config)`, serves `contains` and the tests of keys of the column, while one with `jsonb_path_ops` serves only `contains`.
A comparison of the result of `get`, such as `get("kind").eq("choice")`, and `containedIn` of the column use none of them.

The key of `get` and `getText` is a part of the SQL text rather than a parameter.
A key from the input of a user is safe, but each key makes a statement of its own.

### Telling JSON `null` from a missing key

To find the records that store a JSON `null` value under a key, call `isJsonNull` on the result of `get`:

```ts
await db.field.where(field => field.config.get("placeholder").isJsonNull()).select("id")
```

It is `false` without the key.
On a column, it tells whether the whole value is a JSON `null` value.

`contains` of the result of `get` tells them apart too: `contains(["Yes"])` is `false` for a JSON `null` value and `null` without the key.

Call both on the result of `get` itself: in a query that reads the property from another query, such as with `from`, both values are `NULL`.
`groupBy` puts both into one group, so PostgreSQL rejects `isJsonNull` of such a key in `having`.
For the first or the last element of an array, they do not tell a JSON `null` value in the array from one in place of the array.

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
