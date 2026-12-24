# Filtering

To find records whose columns equal given values, pass an object of the values to `where`:

```ts
await db.form.where({ published: true, name: "Survey" }).select("id")
```

Each `where` adds a condition combined with `AND` with the previous ones.

To find records where a column is `NULL`, pass `null` as its value, or, for a type that [converts its values](../types#values-that-stand-for-null), the value that it stores as `NULL`.
A nullable `json` column, which has no `=`, can only be matched with `NULL` this way.

To exclude `NULL` values, call [`isNotNull()`](./operators#testing-for-null) on the column in a callback, as in `db.field.where(field => field.hint.isNotNull())`.
When you select `hint` from this query, TypeScript still infers `string | null`.
To keep `null` out of the result type, use [`assumeNotNull(field.hint)`](./expressions#values-that-are-never-null).

`where` throws for a value of `undefined`, so that a value missing by mistake does not match more records.
To have TypeScript report such a value, set [`exactOptionalPropertyTypes`](https://www.typescriptlang.org/tsconfig/#exactOptionalPropertyTypes) in your `tsconfig.json`.

## Optional conditions

To filter only by the values that are given, such as by the optional parameters of a search, pass them to `whereDefined`, which leaves out the values of `undefined`:

```ts
const { name, published } = params

const forms = await db.form.whereDefined({ name, published }).select("id", "name")
```

When every value is `undefined`, `whereDefined` adds no condition.
`null` is not left out: it works as in `where`.

Pass a value that the query must always filter by, such as the user whose records it returns, to `where`, so that it is never left out:

```ts
const submissions = await db.submission.where({ userId }).whereDefined({ formId }).select("id")
```

To skip any other condition, pass `TRUE` to `where` in its place, or return it from the callback:

```ts
import { TRUE } from "kern-orm"

const forms = await db.form
  .where(onlyPublished ? { published: true } : TRUE)
  .where(form => (search ? form.name.ilike(`%${search}%`) : TRUE))
  .select("id", "name")
```

## Operators

For conditions other than equality, pass `where` a callback that receives the columns of the query and returns a condition built with their operators:

```ts
await db.form.where(form => form.name.ilike("draft%")).select("id")
```

Columns have the [operators](./operators) of their type.

To find records by a list of IDs, call `in`, such as `form.id.in(ids)`; to also get them in the order of the list, see [Order of a list](./sorting#order-of-a-list).

## Combining conditions

Combine conditions with `and`, `or`, and `not`:

```ts
import { not, or } from "kern-orm"

await db.form
  .where(form => or({ published: true }, form.id.in(draftIds)))
  .where(form => not(form.name.ilike("draft%")))
  .select("id")

await db.form.where(or({ published: true }, { name: "Survey" })).select("id")
```

They also take objects of column values, which match the columns of the query like an object passed to `where`.

To use an object of column values outside `where` and `having`, such as to select whether a record matches it, pass it to `matches` with the columns of the callback:

```ts
import { matches } from "kern-orm"

const forms = await db.form.select(form => ({
  id: form.id,
  isPublishedSurvey: matches(form, { name: "Survey", published: true }),
}))
// forms: { id: string; isPublishedSurvey: boolean }[]
```

### `TRUE` and `FALSE`

To skip a condition, pass `FALSE` in its place in `or`, and `TRUE` in `and` and [`where`](#optional-conditions), such as to show drafts only to an administrator:

```ts
import { FALSE, or } from "kern-orm"

await db.form
  .where(form => or({ published: true }, isAdmin ? form.name.ilike("draft%") : FALSE))
  .select("id")
```

To add a whole clause only in some cases, use [`use`](./composing#conditional-clauses).

## No records

To make a query find no records in some cases, such as for a visitor who may see no forms, call `none` in that case:

```ts
const forms = await db.form
  .use(form => (canView ? form.where({ published: true }) : form.none()))
  .select("id", "name")
// forms: { id: string; name: string }[]
```

The query then resolves as if no record matched, without querying the database, and so do its updates and deletes.
`count`, `exists`, and the other [aggregates](./aggregates) still query the database, and so may queries that select or sort by aggregate functions or SQL fragments.

A query whose `where` conditions together reduce to `FALSE` works in the same way, such as with `where(FALSE)` or `where(form => form.id.in([]))`, also when `and` or another `where` adds more conditions.

PostgreSQL runs the statement triggers of a table even for an update or a delete that changes no row, but not when kern-orm skips the statement.

## Related records

To find records by the values of their related records, such as the fields of published forms, pass an object of the values under the name of the [relation](../schemas#relations):

```ts
await db.field.where({ form: { published: true } }).select("id")
```

A record with many related records, such as a form with its fields, matches when one of them has all the values:

```ts
await db.form.where({ fields: { label: "Email", position: 1 } }).select("id")
```

Objects of relations can be nested, and `and`, `or`, and `not` take them too.
`not({ fields: { label: "Email" } })` finds the forms without an "Email" field, including the forms without fields.

To find records that have any related records, such as the forms that have fields, call `exists` on the relation in the callback of `where`, and negate the condition with `not` to find records without them:

```ts
import { not } from "kern-orm"

const formsWithFields = await db.form.where(form => form.fields.exists()).select("id")

const emptyForms = await db.form.where(form => not(form.fields.exists())).select("id")
```

The callback receives the relations of the table beside its columns.
For conditions on related records other than equality, refine the query of the relation before `exists`:

```ts
await db.form
  .where(form => form.fields.where(field => field.label.ilike("%email%")).exists())
  .select("id")
```

`exists` also checks the rows of any other query, such as one that a [helper](./composing#helpers) prepares, or one of a table that the schema does not relate:

```ts
await db.form
  .where(form => db.submission.where(submission => submission.formId.eq(form.id)).exists())
  .select("id")
```

Start such a query from the same `Db` as the query that it filters.

A condition can also be another query of one Boolean value, such as [`some`](./aggregates#aggregates) of the related records, or `get` of a column of a related record, such as `field => field.form.get("published")`.

## Values of other queries

To compare a column with a value that another query gives, such as to find the fields of the form named "Feedback" in one statement, pass the query in place of the value:

```ts
await db.field.where({ formId: db.form.where({ name: "Feedback" }).get("id") }).select("id")
```

The query gives one value, such as of `get` or of an [aggregate](./aggregates#aggregates); without a row, it gives `NULL`, which matches no record.
Operators take such a query too, such as to find the last field of each form:

```ts
await db.field
  .where(field => field.position.eq(db.field.where({ formId: field.formId }).max("position")))
  .select("id")
```

To apply an operator to the value of a query, such as to find the forms with more than 3 fields, call [`expr`](./expressions#values-of-other-queries) on the query and the operator on its result:

```ts
await db.form.where(form => form.fields.count().expr().gt(3)).select("id")
```

To find records whose column equals any of the values of another query, such as the forms that a user submitted, pass a query of `pluck` to `in`:

```ts
await db.form
  .where(form => form.id.in(db.submission.where({ userId }).pluck("formId")))
  .select("id")
```

Start the query from the same `Db` as the query that it filters.

A query passed to `in` can also use [`distinct`](./selecting#distinct-rows):

```ts
await db.form
  .where(form => form.id.in(db.submission.where({ userId }).pluck("formId").distinct()))
  .select("id")
```

## SQL fragments

For a condition that operators do not cover, write it with the [`sql` template](./sql-fragments):

```ts
import { sql } from "kern-orm"

await db.form.where(form => sql`${form.name} ~ ${"^draft [0-9]+$"}`).select("id")
```

## Reusable conditions

To reuse a condition in queries of a table, define it with [`defineExpression`](./expressions#reusable-expressions), which also takes arguments and can be selected:

```ts
import { defineExpression, matches, or } from "kern-orm"

const publishedOrSurvey = defineExpression(db.form, form =>
  or(matches(form, { published: true }), form.name.ilike("%survey%")),
)

await db.form.where(publishedOrSurvey).select("id")
```
