# Schemas and Relations

## Schemas

Pass your [table](./tables) and [view](./views) declarations to `defineSchema`, then bind the schema to the [database](./getting-started#connect) with `bindSchema`:

```ts
import { bindSchema, defineSchema } from "kern-orm"

export const schema = defineSchema({ form, field, publishedField })

export const db = bindSchema(schema, database)
```

The schema only describes the tables, views, their relations, and [sequences](./sequences), and `db` executes queries on the database.
A schema of kern-orm is not a PostgreSQL schema, which holds tables in the database: to query the tables of a PostgreSQL schema, pass it to `bindSchema` as `schemaName`; see [PostgreSQL schemas](#postgresql-schemas).

Start queries from the tables of `db`, such as `db.form`; see [Queries](./queries/).
Where code has no `Db`, such as code shared by several Dbs, start them from the schema instead; see [Queries without a Db](./queries/composing#queries-without-a-db).

Table keys cannot start with `$`, which schemas and `Db` reserve for their own members.

In code that has only `db`, reach its database with `$database`, such as to [keep a session open](./sessions#sessions-that-stay-open) or to [run queries in a transaction of another library](./interop#transactions-of-another-library).

To reuse tables in several schemas, such as tenant schemas and a shared application schema, include one schema in another; see [Multiple Schemas](./multiple-schemas).

## Relations

Declare relations with `$relations`, listing the relations of each table by name under the key of the table, and use the schema it returns:

```ts
import { defineSchema, many, one } from "kern-orm"

export const schema = defineSchema({ form, field }).$relations({
  form: {
    fields: many(field, { from: "id", to: "formId" }),
  },
  field: {
    form: one(form, { from: "formId", to: "id", required: true }),
  },
})
```

- `many(field, { from: "id", to: "formId" })` relates a form to the fields whose `formId` equals its `id`.
- `one(form, { from: "formId", to: "id", required: true })` relates a field to the form whose `id` equals its `formId`.

Include a [key](./tables#keys) of the target in the columns `to` of `one`, such as its primary key, so that they match at most one record; a [condition](#relations-with-a-condition) of the relation can give the rest of the key.

Without the record, a query of a relation `one` gives `null`, and a query of a required relation rejects with `RequiredRelationError` unless it [filters the record](./queries/relations) or the record is of a table with [soft delete](./soft-delete#related-records).
Set `required: true` on a relation without a condition when the database guarantees the record, such as by a foreign key, and the columns `from` are not nullable.
A relation by a key that [leaves out the deleted records](./soft-delete#reusing-the-keys-of-deleted-records) cannot be required, since a foreign key cannot reference its index.

The name of a relation cannot start with `$` or repeat a column of its table: the callbacks of `select` and `where` get both columns and relations.

To load related records in queries, see [Related Records](./queries/relations), and to filter by them, see [Filtering](./queries/filtering#related-records).

For a composite key, list its columns in arrays of the same length:

```ts
contest: one(contest, { from: ["contestId", "rubricId"], to: ["id", "rubricId"] }),
```

Relate columns of the same SQL type, such as two `uuid` columns; `smallint`, `integer`, and `bigint` columns relate to each other as well, and so do `text` and `varchar` ones.
A [custom type](./custom-types#operators) needs the operators of `equalityOperators` to be related.

To share relations between schemas, see [Multiple Schemas](./multiple-schemas#schemas).

### Relations through a table

For a many-to-many relation, such as the users who edit each form, declare the join table like any other table, include it in the schema, and pass it to `many` as `through`:

```ts
const formEditor = declareTable(
  "form_editor",
  {
    formId: t.uuid,
    userId: t.uuid,
    role: t.text,
    addedAt: t.timestamptz.hasDefault(),
  },
  { primaryKey: ["formId", "userId"] },
)

export const schema = defineSchema({ form, user, formEditor }).$relations({
  form: {
    editors: many(user, {
      from: "id",
      through: { table: formEditor, from: "formId", to: "userId" },
      to: "id",
    }),
  },
  user: {
    editedForms: many(form, {
      from: "id",
      through: { table: formEditor, from: "userId", to: "formId" },
      to: "id",
    }),
  },
})
```

Read the keys in order: the `id` of a form equals `formId` of the join table, whose `userId` equals the `id` of a user.
For a composite key on either side, list its columns in arrays, as for other relations.

The table can also hold records of its own, such as the fields of a form, which link it to their answers:

```ts
form: {
  answers: many(answer, {
    from: "id",
    through: { table: field, from: "formId", to: "id" },
    to: "fieldId",
  }),
},
```

Query such a relation as any relation declared with `many`; see [Records related through a table](./queries/relations#records-related-through-a-table).

### Relations with a condition

To relate only some records of a table, such as the fields of a form that are not archived, give the values of their columns as `where`:

```ts
form: {
  activeFields: many(field, { from: "id", to: "formId", where: { archivedAt: null } }),
},
```

Every query of the relation applies the condition, also when you [filter](./queries/filtering#related-records) or [sort](./queries/sorting#related-records) forms by it.

`where` takes values of columns and compares them with SQL `=`; a value that the column stores as `NULL`, usually `null`, matches `NULL`.
It uses `=` also in a column whose type [replaces `eq`](./custom-types#operators).
For another condition, such as a range of positions, call `where` on the relation [in the query](./queries/relations).

In a relation declared with `one`, the values can complete a [key](./tables#keys) of the target, such as the kind of a message when each form has one message of each kind:

```ts
const message = declareTable(
  "form_message",
  {
    id: t.uuid.primaryKey(),
    formId: t.uuid,
    kind: t.enum("form_message_kind", ["greeting", "thanks"]),
    text: t.text,
  },
  { unique: [["formId", "kind"]] },
)

export const schema = defineSchema({ form, message }).$relations({
  form: {
    thanks: one(message, { from: "id", to: "formId", where: { kind: "thanks" } }),
  },
})
```

A column compared with `NULL` does not complete a key, since a unique index allows several records with `NULL`.

A relation `one` with a condition cannot be required, so selecting its record gives `null` when none matches.
To make the query reject instead, call `required` on the relation, such as `form.thanks.required().select("text")`.

In `through`, `where` chooses the rows of the table that relate the records, such as the links of forms in a table that links files to records of several tables:

```ts
form: {
  files: many(file, {
    from: "id",
    through: {
      table: fileLink,
      from: "objectId",
      to: "fileId",
      where: { objectType: "form" },
    },
    to: "id",
  }),
},
```

## Database of the current context

When your application gets its database from dependency injection, such as to give tests a database of their own, pass a function that returns it instead of the database, such as with [Ripple DI](https://github.com/IlyaSemenov/ripple-di):

```ts [src/db.ts]
import { bindSchema, createDatabase } from "kern-orm"
import { postgresJsDriver } from "kern-orm/db/postgres-js"
import postgres from "postgres"
import { defineDependency } from "ripple-di"

export const useDatabase = defineDependency(
  () => createDatabase({ driver: postgresJsDriver(postgres(process.env.DATABASE_URL!)) }),
  { dispose: database => database.close() },
)

export const db = bindSchema(schema, () => useDatabase())
```

Import `db` and query it as usual.
In the setup of your tests, provide the test database:

```ts
// test/setup.ts
import { install, provide } from "ripple-di"

install(provide(useDatabase, testDatabase))
```

`db` calls the function for each statement that it runs on the database, and at the start of `$transaction`, `$session`, and `$lock`, and for `$afterCommit`, in the async context of the caller; building a query does not call it.
`$isInTransaction()` and `$database` call it too, so that test helpers and [migrations](../migrations/applying) given `db.$database` or `db` use the database of the context.

The function must return the same database within a transaction or session, such as by providing the database for a whole request or test.

## PostgreSQL schemas

To query tables in a specific PostgreSQL schema, pass `schemaName`; without it, PostgreSQL finds them through `search_path`, which you can override for a [transaction](./transactions#search-path):

```ts
export const db = bindSchema(schema, database, { schemaName: "app" })
```

For a PostgreSQL schema per tenant, pass a function that returns the schema of the current request; one `db` then serves every tenant, since the function is called on every query:

```ts
// useTenant() returns the tenant of the current request
export const db = bindSchema(schema, database, { schemaName: () => useTenant().schema })

await db.form.select("id") // FROM "tenant_1"."form"
```

Read the PostgreSQL schema of a `Db` with `$schemaName`, which calls the function, if any; without `schemaName`, it is `undefined` rather than the schema that `search_path` finds:

```ts
db.$schemaName // "tenant_1"
```

### Tables of several PostgreSQL schemas

To query a table of another PostgreSQL schema together with the tables of `db`, such as the users that a sign-in service keeps in `auth`, name the schema in the declaration of the table:

```ts
export const submission = declareTable("form_submission", {
  id: t.uuid.primaryKey(),
  userId: t.uuid,
})

export const user = declareTable(
  "user",
  {
    id: t.uuid.primaryKey(),
    email: t.text,
  },
  { schemaName: "auth" },
)

export const schema = defineSchema({ submission, user }).$relations({
  submission: {
    user: one(user, { from: "userId", to: "id", required: true }),
  },
})

export const db = bindSchema(schema, database, { schemaName: "app" })

// Reads "app"."form_submission" and "auth"."user".
const submissions = await db.submission.select("id", submission => ({
  user: submission.user.select("email"),
}))
```

The declaration takes precedence over `bindSchema`, also when `bindSchema` gets a function or no `schemaName`.
[`declareView`](./views) and [`declareSequence`](./sequences) take the same option.

The option does not apply to the enums of the columns: name the schema of an enum outside the schema of `db` in its type, such as `t.enum("auth.user_role", ["admin", "member"])`.

If both schemas have a table of the same name, declare each one and give them different keys in `defineSchema`:

```ts
export const form = declareTable("form", {
  id: t.uuid.primaryKey(),
  name: t.text,
})
export const formTemplate = declareTable("form", form.columns, { schemaName: "saas" })

export const schema = defineSchema({ form, formTemplate })
```

## Inspecting the declarations of a schema

Read table and view declarations from `db.$schema.$tables` and sequence declarations from `db.$schema.$sequences`.
Both maps use the keys passed to `defineSchema`.
For example, a function that lists the declared sequence names can take an `AnyDb`:

```ts
import type { AnyDb } from "kern-orm"

function listSequenceNames(db: AnyDb) {
  return Object.values(db.$schema.$sequences).map(sequence => sequence.name)
}
```
