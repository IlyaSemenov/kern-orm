# PostgreSQL schema of an enum

A statement names the type of an enum where it casts a value to it, such as in `param`, `caseWhen`, `positionIn`, and the values of a pagination cursor; elsewhere PostgreSQL takes the type from the column.
An enum named without a schema is in the PostgreSQL schema of the `Db`, as its tables are:

```ts
const status = t.enum("form_status", ["draft", "published"])

export const db = bindSchema(schema, database, { schemaName: () => useTenant().schema })

// $1::"tenant_1".form_status
param(status, "draft")
```

The migrations of a tenant create its enums beside its tables, so no user has to know which operations write a cast.

An enum in another schema has it in its name, such as `t.enum("public.form_status", ...)`.
`defineType({ sqlType: "form_status" })` keeps the lookup through `search_path`, also that of a transaction.

## The search path

An enum could resolve through `search_path`, as the name of a type of `defineType` does.
But then the ordinary declaration works in inserts and filters, and fails in the first cursor or `param`, with a `Db` that knows the schema.
If `public` and the schema of the `Db` have enums of one name, a statement that compares only casts, without a column, takes one of them without an error, whichever rule applies.

## An option of the type

`t.enum(name, values, { schema: "db" })` would keep both rules, but leave the failure as the default, and a user finds the option only after it.

## The schema of the table of a column

A column of a table whose declaration names its schema could look for its enum there.
But `param(status, value)` has no table, so one type would name two enums in one statement.

## Every type

Every type named by the options of `defineType` could follow the schema too.
But most of them are types of extensions, such as `geometry`, which one schema holds for all the tables.
