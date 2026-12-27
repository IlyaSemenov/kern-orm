# Helpers

To reuse clauses across queries of the same table, such as the fields that they select, define a helper with `defineHelper` and apply it with `use`:

```ts
import { defineHelper } from "kern-orm"

const selectFormSummary = defineHelper(db.form, form => form.select("id", "name"))

const forms = await db.form.where({ published: true }).use(selectFormSummary)
// forms: { id: string; name: string }[]
```

A helper that calls `select` adds its fields to those of the query, and replaces the ones selected under the same keys.

## Parameters

To pass parameters to a helper, list them after the query in its callback, and pass their values after the helper in `use`:

```ts
const searchForms = defineHelper(db.form, (query, search: string) =>
  query.where(form => form.name.icontains(search)),
)

const forms = await db.form.select("id", "name").use(searchForms, "survey")
```

A helper is also a function of a query: `searchForms(db.form, "survey")` is the same as `db.form.use(searchForms, "survey")`.

## Related records

To load the same [related records](./relations) in several places, select them in a helper:

```ts
const selectFormWithFields = defineHelper(db.form, form =>
  form.select(columns => ({
    fields: columns.fields.select("id", "label"),
  })),
)

const forms = await db.form.select("id").use(selectFormWithFields)
// forms: { id: string; fields: { id: string; label: string }[] }[]
```

## Fields computed in code

To add a field computed in code to the fields that a query selects, spread the record in the callback of [`map`](./selecting#results-converted-in-code):

```ts
const selectFormWithSlug = defineHelper(db.form, form =>
  form.select("id", "name").map(row => ({ ...row, slug: slugify(row.name) })),
)

const forms = await db.form.select("published").use(selectFormWithSlug).orderBy("name")
// forms: { published: boolean; id: string; name: string; slug: string }[]
```

Apply only one helper that calls `map` to a query, after the helpers that select fields.
Those helpers can still call `map` on the queries of [related records](#related-records) that they select, such as `form.fields.select("label").map(toView)`.

After applying the helper, you can still choose the rows, such as with `where` and `orderBy`, or count them with `count`.

### Keeping the other fields

To keep the other fields that the query selects, such as `published` above, and their types, follow these rules in the callback of `map`:

- Change or remove only the fields that the helper selects or adds, and spread the rest.
- If a later `map` of the helper reads an added field, give the field in every record, such as `slug: row.name ? slugify(row.name) : undefined`.
  A record without it keeps the `slug` that the query selects, which may have another type.
- If you define the callback as a separate function, make it generic over the record, such as `<Row extends { name: string }>(row: Row) => ({ ...row, slug: slugify(row.name) })`.
  Otherwise, the type of the result lacks the other fields.

To convert every field, such as with a serializer, or to remove a field that the helper does not select, call `map` on the query instead.

## Inserts, updates, and deletes

To return the fields of a helper from an insert, an update, or a delete, including fields computed in code, apply the helper to it with `use`:

```ts
const form = await db.form.insert({ name: "Survey", published: false }).use(selectFormWithSlug)
// form: { id: string; name: string; slug: string }
```

A helper for a mutation can call only `select` and `map`: a mutation has no `where`, `orderBy`, or `take`.

## Joined tables

To reuse a [join](./joins), define it in a helper.
The callbacks of later methods read the joined columns under `$joined`:

```ts
const joinForm = defineHelper(db.submission, submission =>
  submission.join({ form: db.form }, columns => columns.$joined.form.id.eq(columns.formId)),
)

const submissions = await db.submission
  .use(joinForm)
  .orderBy(submission => [submission.$joined.form.name, submission.id])
  .select("id", submission => ({
    formName: submission.$joined.form.name,
  }))
// submissions: { id: string; formName: string }[]
```

- Apply such a helper before `take`, `find`, and the other methods that give one row.
- Give each joined table a unique name within the query, including the tables that helpers join.
- When a helper joins the table only under a condition, use its columns inside the helper: TypeScript does not show the table under `$joined` after it.

## Choosing between helpers

To choose between helpers that give different fields or rows, make the choice in a callback of `use`:

```ts
const forms = await db.form.use(form =>
  withFields ? form.use(selectFormWithFields) : form.use(selectFormSummary),
)
```

The result is that of either helper.
TypeScript rejects most such choices in the argument itself, as in `use(withFields ? selectFormWithFields : selectFormSummary)`.

## Rows and values

Besides filtering and selecting fields, a helper can:

- return one row with `take`, optionally followed by `optional`, `nullable`, or `required`;
- select values with [`pluck`](./selecting#values) or [`get`](./selecting#one-value), in place of the fields of the query;
- [sort and paginate](./sorting) the rows;
- [remove duplicates](./selecting#distinct-rows) or [keep the first row of each group](./selecting#first-row-of-each-group);
- [group the rows](./aggregates#grouping);
- [lock the rows](../locks#locking-rows), except in a query with `groupBy`.

Some methods must be called in a certain order, or outside the helper:

- Apply a helper that calls `limit`, `offset`, `distinct`, or `distinctOn` before `take`, `get`, aggregates, such as `count`, and `exists`.
- Apply a helper that calls `groupBy` before aggregates, `exists`, and `map`.
- Call `clearSelect`, aggregate methods such as `count`, `exists`, and `transform` outside the helper.

### Helpers that need the entire ordered list

If your helper needs the entire ordered list, call `query.use(requireOrderedRows)` before applying a limit or offset.
It returns the query unchanged, or throws in these cases:

- the query has no order, or returns a single row;
- it has a limit, an offset, or a row lock;
- without `groupBy`, a selected field, a sort key, or a key of `distinctOn` contains an aggregate, or a SQL fragment that may aggregate the rows.

## Type of the result

To name the type of a record or a value that a helper gives, pass the helper to `ResultOf`:

```ts
import type { ResultOf } from "kern-orm"

type FormSummary = ResultOf<typeof selectFormSummary>
// FormSummary: { id: string; name: string }
```

It gives one record with only the fields the helper selects, one value for `pluck` or `get`, or the result of the `map` callback.

## Helpers for several Dbs

You can apply a helper that selects related records in every `Db` whose schema has these relations, such as the [tenant and SaaS Dbs](../multiple-schemas#shared-code).

When the code that defines a helper has no `Db`, define it with a table of the schema, such as `schema.form`.
Pass the table returned by `declareTable`, such as `form`, when the helper does not need the relations of the table.
