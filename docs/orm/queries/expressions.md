# Expressions

To compute a value of each row from columns and other queries, such as a fallback for `NULL`, the largest of several values, or a value chosen by conditions, call a function of `kern-orm` in the callback of a query.
Use the resulting expression as you use a column: select it, filter and sort by it, or pass it to an aggregate or an update.
To use one expression in several queries, [define it once](#reusable-expressions).

For what these functions do not cover:

- to compute a value over the rows of a query, such as `count()` or `max(field.position)`, call an [aggregate function](./aggregates#several-aggregates-at-once);
- to compute with numbers, or to change the case of text or get its length, call an [operator](./operators) of the column;
- to combine conditions, call [`and`, `or`, and `not`](./filtering#combining-conditions);
- to sort by the position of a value in a list, call [`positionIn`](./sorting#order-of-a-list);
- for anything else, write a [`sql` fragment](./sql-fragments).

## Replacing NULL

To get another value instead of `NULL`, such as a placeholder for a field without a hint, pass the expression and the fallback to `coalesce`:

```ts
import { coalesce } from "kern-orm"

const fields = await db.field.select(field => ({
  label: field.label,
  hint: coalesce(field.hint, "No hint"),
}))
// fields: { label: string; hint: string }[]
```

It gives the first of its values other than `NULL`, so it takes several fallbacks.
Each of them is a plain value, an expression, or a [query of one value](#values-of-other-queries).

A query can come first too, such as an [aggregate of related records](./relations#aggregates-of-related-records):

```ts
const forms = await db.form.select(form => ({
  name: form.name,
  lastPosition: coalesce(form.fields.max("position"), 0),
}))
// forms: { name: string; lastPosition: number }[]
```

A query without a row gives `NULL` here, so the function replaces a missing row too.
To keep a missing row missing, call the [method `coalesce`](./selecting#one-value) of the query instead.

## Values that are never NULL

To get the values of a nullable column without `null` in their type from a query that leaves out `NULL`, pass the column to `assumeNotNull`:

```ts
import { assumeNotNull } from "kern-orm"

const hints = await db.field
  .where(field => field.hint.isNotNull())
  .pluck(field => assumeNotNull(field.hint))
// hints: string[]
```

A filter alone does not change the type of the column.

`assumeNotNull` takes any expression with a type and changes neither the SQL nor the result, so make sure that the value is never `NULL`.

To pass a [query of one value](#values-of-other-queries), call `expr` on it.

## Largest and smallest values

To take the largest of several values, such as the time of the last change of a form or of its fields, pass them to `greatest`; `least` takes the smallest one:

```ts
import { greatest } from "kern-orm"

const forms = await db.form.select(form => ({
  name: form.name,
  lastChange: greatest(form.updatedAt, form.fields.max("updatedAt")),
}))
// forms: { name: string; lastChange: string }[]
```

They skip `NULL`, so a form without fields still has its own time; the result is `NULL` only when all the values are.

## Type of the result

Pass an expression or a query first: its type reads the result and gives it its operators, and plain values among the others are encoded with it:

```ts
await db.form.where(form => coalesce(form.fields.max("position"), 0).gt(3)).select("id")
```

A [`sql` fragment](./sql-fragments#types-of-fragments) needs a type to come first, such as ``coalesce(sql(t.integer)`array_length(${form.tags}, 1)`, 0)``.

To use the current time when a form has no fields, pass `now()` as the fallback.
PostgreSQL always returns a value for `now()`, so call `assumeNotNull()` on the fragment to keep `null` out of the result type.

```ts
import { coalesce, sql } from "kern-orm"

const now = sql`now()`.assumeNotNull()
const forms = await db.form.select(form => ({
  lastChange: coalesce(form.fields.max("updatedAt"), now),
}))
// forms: { lastChange: string }[]
```

PostgreSQL computes the result in the wider of the types of the values, so pass the wider one first when they have different formats, such as a `timestamptz` before a `timestamp`.

## Values by conditions

To choose a value by conditions, such as a weight for the label of a field, pass its type, the branches, and the value for other cases to `caseWhen`:

```ts
import { caseWhen } from "kern-orm"
import * as t from "kern-orm/types"

const fields = await db.field.select(field => ({
  label: field.label,
  weight: caseWhen(
    t.integer,
    [
      [field.label.eq("Name"), 100],
      [field.label.eq("Email"), 50],
    ],
    0,
  ),
}))
// fields: { label: string; weight: number }[]
```

The first branch whose condition holds gives the value.
Without the last argument, the value is `NULL` when no condition holds.

A condition is an expression or a [query of one Boolean value](./filtering#related-records), such as of `exists`.
A value is a plain value of the type, `null`, an expression, or a query of one value.

The type reads the result and gives it its operators, and plain values are encoded with it.

Combine it with the other functions and aggregates, such as to take the largest weight of the fields of a form:

```ts
const forms = await db.form.select(form => ({
  name: form.name,
  weight: coalesce(
    form.fields.max(field => caseWhen(t.integer, [[field.label.eq("Name"), 100]], 50)),
    0,
  ),
}))
// forms: { name: string; weight: number }[]
```

## Converting to another type

To compare or compute with a value as another PostgreSQL type, such as with a number that a JSON column stores, pass the expression and the type to `cast`:

```ts
import { cast } from "kern-orm"
import * as t from "kern-orm/types"

const fields = await db.field
  .where(field => cast(field.config.getText("limit"), t.integer).gt(3))
  .select("id")
```

It is the SQL `value::type`.
The type reads the result and gives it its operators.

PostgreSQL rejects the statement when it cannot convert a value, such as the text `1.5` to `integer`.
The conversion leaves out type parameters: `cast(form.name, t.varchar.with(2))` does not shorten the name.

If the value is `NULL`, so is the result, which reads as `null` unless the type gives [another value](../types#values-that-stand-for-null) for `NULL`.
A JSON `null` value of a `jsonb` expression becomes `NULL` too when you convert it to a number or a Boolean value, on [PostgreSQL 18 and newer](../postgresql-versions#queries-that-require-postgresql-18).
So the type of the result always allows `NULL` for a JSON value, and also for a Boolean value and a `sql` fragment without a type; to leave it out, use [`assumeNotNull`](#values-that-are-never-null).

## Constant values

To select a constant, such as a label identifying the source of each record, pass it to [`fixed`](./selecting#values-from-code), which leaves it out of the SQL statement.

Operators and functions take plain values directly, such as `form.name.eq("Untitled")`, but a plain array leaves `null` in the type of the result.
When the result must not be `null`, pass the type and the array to `param`:

```ts
import { coalesce, param } from "kern-orm"
import * as t from "kern-orm/types"

const forms = await db.form.select(form => ({
  id: form.id,
  tags: coalesce(form.tags, param(t.array(t.text), [])),
}))
// forms: { id: string; tags: string[] }[]
```

For a constant condition, use [`TRUE` and `FALSE`](./filtering#true-and-false).

## Values of other queries

A query of a table that returns one value, such as a call of `get`, `exists`, or an [aggregate](./aggregates#aggregates), goes where an expression does: in a function, as the operand of an operator, as a [condition](./filtering#related-records) when its value is Boolean, as a key of [sorting](./sorting#related-records) or [grouping](./aggregates#keys-of-expressions), and as a value of an [insert](./mutations#inserting) or an [update](./mutations#updating).
The statement reads the value together with the query that uses it, and a query without a row gives `NULL`.

To call an operator on the value of such a query, such as to tell whether the form of each field is a survey, call `expr` on the query and the operator on its result:

```ts
const fields = await db.field.select(field => ({
  id: field.id,
  inSurvey: field.form.get("name").expr().ilike("%survey%"),
}))
// fields: { id: string; inSurvey: boolean }[]
```

`expr` gives an expression with the operators of the type of the value.

## Reusable expressions

To use an expression by a key, as a column of its table, declare a [computed column](../tables#computed-columns).

To use one expression with arguments or relations in several queries, such as whether a form has a field with a label, define it with `defineExpression` and call it with the columns of the query and its arguments:

```ts
import { defineExpression } from "kern-orm"

const hasField = defineExpression(db.form, (form, label: string) =>
  form.fields.where({ label }).exists(),
)

const forms = await db.form
  .where(form => hasField(form, "Email"))
  .select(form => ({
    id: form.id,
    hasPhone: hasField(form, "Phone"),
  }))
// forms: { id: string; hasPhone: boolean }[]
```

Call it in a callback of a query where you could write its expression, such as in `orderBy`, `get`, an aggregate, `update`, `or`, or another reusable expression.
Pass an expression without further parameters directly, such as `db.form.where(hasFields)`.

In a reusable expression, an object of column values cannot be a condition on its own or in `and`, `or`, and `not`.
To use one, call [`matches`](./filtering#combining-conditions), such as `matches(form, { published: true })`.

To accept a value or a column of another query as an argument, type the parameter as both, such as `label: string | Expression<string>`.

When the code that defines an expression has no `Db`, such as code [shared by several Dbs](../multiple-schemas#shared-code), define it with a table of the schema, such as `schema.form`.

To call an expression in queries of schemas that do not share the relations of the table, define it with `form` itself as returned by `declareTable`; it then receives only the columns:

```ts
const isSurvey = defineExpression(form, form => form.name.ilike("%survey%"))

await tenantDb.form.where(isSurvey).select("id")
await saasDb.form.where(isSurvey).select("id")
```
