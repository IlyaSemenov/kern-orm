# Composing and Reusing Queries

## Conditional clauses

To add a clause only when a condition is met, pass a callback to `use` and return the query with or without the clause:

```ts
const forms = await db.form
  .select("id", "name")
  .orderBy("name")
  .use(form => (showAll ? form : form.limit(20)))
// forms: { id: string; name: string }[]
```

The callback returns the query it receives or one built from it.

To filter only in some cases, such as by the parameters of a search, use [`whereDefined` or `TRUE`](./filtering#optional-conditions) instead.

Branches of the callback can return different rows or fields, and the result is then the result of either branch.
Call the methods that change the rows or fields, such as `select`, `take`, and `get`, before `use` or in each branch rather than after it:

```ts
const forms = await db.form.select("id", "name").use(form => (single ? form.take() : form))
// forms: { id: string; name: string } | { id: string; name: string }[]
```

To return the fields of an insert, an update, or a delete only when a condition is met, pass a callback to its `use` in the same way:

```ts
const result = await db.form
  .insert({ name: "Survey", published: false })
  .use(query => (returnFields ? query.select("id", "name") : query))
// result: number | { id: string; name: string }
```

## Conditional fields

To select a field only when a condition is met, such as the hint of each field only for an editor, fill the field with [`fixed`](./selecting#values-from-code) in the other case:

```ts
import { fixed } from "kern-orm"

const fields = await db.field.select(field => ({
  id: field.id,
  hint: withHints ? field.hint : fixed(null),
  form: withForms ? field.form.select("name") : fixed(null),
}))
// fields: { id: string; hint: string | null; form: { name: string } | null }[]
```

The records keep one type, and without the condition the database does not read the column or run the nested query.

To sort by such a field, sort by it under the same condition:

```ts
const fields = await db.field
  .select(field => ({
    id: field.id,
    hint: withHints ? field.hint : fixed(null),
  }))
  .orderBy((field, selected) => (withHints ? selected.hint : []))
```

## Helpers

To reuse clauses across queries of the same table, such as the fields that they select, define a helper with `defineHelper` and apply it with `use`:

```ts
import { defineHelper } from "kern-orm"

const selectFormSummary = defineHelper(db.form, form => form.select("id", "name"))

const forms = await db.form.where({ published: true }).use(selectFormSummary)
// forms: { id: string; name: string }[]
```

[Helpers](./helpers) can also take parameters, select related records, compute fields in code, join tables, and select what inserts, updates, and deletes return.

## Reusable queries

To reuse a query in several places, build it from `db` and await it wherever you need its result:

```ts
export const publishedForms = db.form.where({ published: true }).select("id", "name")

const forms = await publishedForms
```

Each `await` executes the query again.

`ResultOf` gives the type of each of its records, or of its values with [`pluck`](./selecting#values) and [`get`](./selecting#one-value):

```ts
import type { ResultOf } from "kern-orm"

type PublishedForm = ResultOf<typeof publishedForms>
```

You can also use `ResultOf` for [SQL queries](./sql-statements#rows) built with `db.$query`.

When your application gets its database from dependency injection, bind `db` to a function that returns the [database of the current context](../schemas#database-of-the-current-context).
Each query built from `db` then runs on the database of the context where it is awaited.

For a reusable condition or value, use [`defineExpression`](./expressions#reusable-expressions).

## Queries without a Db

To define a query in code that has no `Db`, such as code [shared by several Dbs](../multiple-schemas#shared-code), start it from the schema, such as `schema.form`, and execute it with `$execute` of the `Db` that runs it:

```ts
export const publishedForms = schema.form.where({ published: true }).select("id", "name")

const forms = await db.$execute(publishedForms)
```

Queries that [change records](./mutations) work the same way, such as `db.$execute(schema.form.find(formId).delete())`.

Any `Db` can execute such a query, such as the [tenant and SaaS](../multiple-schemas) ones, if its schema contains the tables and [sequences](../sequences) of the query and the relations that it selects.

Start these from the schema too:

- [other nested queries](./relations#other-queries), such as `schema.field`;
- [joined tables](./joins), such as `{ form: schema.form }`;
- [several queries at once](./selecting#several-queries-at-once), with `schema.$select`.

Such a query is not bound to a database, so an async function can return it without executing it.

## Functions that take list queries

To write a function that takes a query of a list of records or values of any table, such as a pagination of your own, type the state `S` of the query with `ListQueryState`, and the rows in the callback of [`transform`](./selecting#results-converted-in-code) with `S["result"][]`:

```ts
import type { ListQueryState, QueryBinding, SelectQuery } from "kern-orm"

export function firstRows<S extends ListQueryState, Binding extends QueryBinding>(
  query: SelectQuery<S, Binding>,
  limit: number,
) {
  return query.limit(limit + 1).transform((rows: S["result"][]) => ({
    items: rows.slice(0, limit),
    hasMore: rows.length > limit,
  }))
}

const { items, hasMore } = await firstRows(db.form.orderBy("name").select("id", "name"), 20)
// items: { id: string; name: string }[]
```

`Binding` tells TypeScript whether the input query is bound to a `Db` and preserves that distinction in the result of `firstRows`.
With `db.form` (`"bound"`), await the result directly.
With `schema.form` (`"unbound"`), pass it to `db.$execute`.

`S["result"]` is the record or value of each row; without the type of `rows`, TypeScript infers `items` as `unknown[]`.
Use `RecordListQueryState<typeof form>` for a function that takes only records of one table, and `QueryStateOf<typeof form>` for one that takes any select query of the table, also of one row.

## Functions that take relation names

To write a function that takes names of relations of any table, such as those that an API may return, type the names with `RelationNameOf`, and list the relations of the table with `relationNamesOf`:

```ts
import type { AnySelectQuery, RelationNameOf } from "kern-orm"
import { relationNamesOf } from "kern-orm"

export function defineResource<Q extends AnySelectQuery>(query: Q, allowed: RelationNameOf<Q>[]) {
  const relations = relationNamesOf(query)
  for (const name of allowed) {
    if (!relations.includes(name)) {
      throw new Error(`Unknown relation ${name}`)
    }
  }
  return { query, allowed }
}

const formResource = defineResource(db.form, ["fields"])
```

TypeScript rejects a misspelled name in the call.
To keep this check in a function that passes its query to `defineResource`, make that function generic over the query too: with a parameter of type `AnySelectQuery`, any string is accepted.

To also take a callback that changes the query of the relation, such as to filter or sort the related records, type its parameter with `RelatedQueryOf`:

```ts
import type { AnySelectQuery, RelatedQueryOf, RelationNameOf } from "kern-orm"

export function defineInclude<Q extends AnySelectQuery, Name extends RelationNameOf<Q>>(
  query: Q,
  name: Name,
  modify: (related: RelatedQueryOf<Q, Name>) => AnySelectQuery,
) {
  return { query, name, modify }
}

const formFields = defineInclude(db.form, "fields", query =>
  query.orderBy("label").select("id", "label"),
)
```

The callback takes the same query that the callback of `select` receives as `form.fields`.

The relations are those that the [schema](../schemas#relations) defines for the table, whatever the query selects or joins.
A query of `from(form)` has none, since it starts from a table without a schema.

`query.table.columns` has the columns of the table by their keys.

## Queries in a published package

If a package that you publish exports tables, queries, or helpers, require `kern-orm` in its `peerDependencies` by the range of the version that you build it with, such as `^1.3.0`.
Its declarations keep working with later 1.x versions, so you need not release your package again for a new minor version of kern-orm.
A minor version may add operators to built-in types, so this excludes declarations that rely on the exact set of operators of a built-in type, or on another type supporting all of them.
Your declarations may name types of `kern-orm/internal`; do not import this entry point in your code, since its types may change in any minor version.

Emit the declarations with `"module": "nodenext"` in `tsconfig.json`.
With `"moduleResolution": "bundler"`, they may import types from `kern-db`, which fails to compile in an application where the package manager does not let your package import it.
