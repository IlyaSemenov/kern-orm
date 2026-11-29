# Schema Helpers

Build the steps of typical changes, such as creating a table or an index, with helpers: each helper builds the SQL of the change together with the SQL that undoes it.

```ts
import { addColumn, createIndex, defineMigration } from "kern-migrations"

export default defineMigration([
  addColumn("form", "slug", "text"),
  createIndex("form", ["slug"], { unique: true }),
])
```

Pass the names of tables, columns, indexes, constraints, sequences, enum types, views, functions, and parameters without quotes: helpers quote them.
Pass definitions, conditions, defaults, the columns of an index, and the queries of views as SQL, quoting a name in them where SQL needs it, such as `'"order"'`.
The query of the definition `from` of `replaceView` and that of the definition of `dropView` must give the columns that the view has.
When the view was created of `SELECT *` and the table has gained columns since, pass instead a definition whose query lists the columns of the view.
When you build SQL text from values of your code, quote names with `quoteIdentifier` and strings with `quoteLiteral`, both from `kern-migrations`.

- Tables:
  - `createTable(table, columns, options)` and `dropTable` with the same arguments; the options are `constraints` and `singleton`, which creates the singleton index of the table too.
  - `renameTable(from, to)`.
  - [`alterTable(table, changes)`](#change-several-columns-and-constraints), which drops, changes, and adds columns, and drops and adds constraints, in one `ALTER TABLE`.
- Columns:
  - `addColumn(table, column, definition)` and `dropColumn` with the same arguments.
  - [`addColumns(table, columns)`](#change-several-columns-and-constraints) and `dropColumns` with the same arguments.
  - `renameColumn(table, from, to)`.
  - [`changeColumn(table, column, from, to)`](#change-a-column) and [`changeColumns(table, columns)`](#change-a-column).
- Indexes:
  - `createIndex(table, columns, options)` and `dropIndex` with the same arguments; the options are `name`, `unique`, `nullsNotDistinct`, `using`, `include`, `where`, and [`concurrently`](./outside-transaction).
  - `createSingletonIndex(table, { name })` and `dropSingletonIndex` with the same arguments, which create and drop a unique index of `(true)` that keeps a table to at most one row, such as a [singleton table](../orm/singleton-tables) of the ORM.
- Constraints:
  - `addConstraint(table, name, definition)` and `dropConstraint` with the same arguments.
  - [`addConstraints(table, constraints)`](#change-several-columns-and-constraints) and `dropConstraints` with the same arguments.
  - `changeConstraint(table, name, from, to)`.
- Sequences:
  - `createSequence(name, options)` and `dropSequence` with the same arguments; the options are `type`, `increment`, `minValue`, `maxValue`, `start`, `cache`, and `cycle`.
  - `renameSequence(from, to)`.
  - `changeSequence(name, from, to)`.
- Views:
  - [`defineView(name, query, options)`](#create-a-view), which builds no step but the definition that the other view helpers take; the options are `checkOption`, `securityBarrier`, and `securityInvoker`.
  - [`createView(definition)`](#create-a-view) and `dropView` with the same definition.
  - [`replaceView(from, to, options)`](#replace-the-query-of-a-view), whose only option is [`rollback`](#replace-the-query-of-a-view).
- Functions:
  - [`defineFunction(name, parameters, definition)`](#create-a-function), which builds no step but the definition that the other function helpers take.
  - [`createFunction(definition)`](#create-a-function) and `dropFunction` with the same definition.
  - [`replaceFunction(from, to)`](#replace-the-definition-of-a-function).
  - [`recreateFunction(from, to)`](#change-the-parameters-of-a-function), which builds two steps: one that drops the function, and one that creates it again with its owner and privileges.
- Enum types:
  - `createEnum(name, values)` and `dropEnum` with the same arguments; pass the values without quotes, such as `createEnum("user_role", ["admin", "member"])`.
- Extensions:
  - [`createExtension(name, { schema })`](#extensions).

For a change that no helper covers, write a [step of SQL](./writing#sql-steps), or [a helper of your own](./custom-helpers) to reuse it in several migrations.

## Change several columns and constraints

Pass `alterTable` the columns and constraints to add by name, such as columns with `CHECK` constraints on them:

```ts
alterTable("job", {
  addColumns: {
    max_items: "integer",
    sealed: "boolean NOT NULL DEFAULT false",
  },
  addConstraints: {
    job_max_items_check: "CHECK (max_items >= 1)",
    job_sealed_check: "CHECK (NOT sealed OR max_items IS NOT NULL)",
  },
})
```

It builds one `ALTER TABLE`, in which PostgreSQL can validate several `CHECK` constraints in a single scan of the table.

To drop columns and constraints, pass them in `dropColumns` and `dropConstraints` with their definitions.
`alterTable` drops before it adds, so dropping and adding a constraint of the same name replaces its definition:

```ts
alterTable("form", {
  dropColumns: {
    legacy: "text",
  },
  dropConstraints: {
    form_price_check: "CHECK (price > 0)",
  },
  addConstraints: {
    form_price_check: "CHECK (price >= 0)",
  },
})
```

To change columns in the same `ALTER TABLE`, pass them in `changeColumns` as [`changeColumns`](#change-a-column) takes them.
PostgreSQL drops before it changes the types of columns, and changes them before it adds, so a step can replace a constraint that does not fit the new type of its column:

```ts
alterTable("form", {
  dropConstraints: {
    form_price_check: "CHECK (price <> '')",
  },
  changeColumns: {
    price: [
      { type: "text", using: "price::text" },
      { type: "integer", using: "price::integer" },
    ],
  },
  addConstraints: {
    form_price_check: "CHECK (price > 0)",
  },
})
```

The `using` of a changed column reads the values before the step, also of the columns that the step drops, but not of those that it adds.
On rollback, the `using` of the first state reads the columns that the step added, but not those that rollback adds again.

Rolling back drops what it added, changes back what it changed, and adds again what it dropped.

For changes of one kind, pass the record alone to `addColumns`, `dropColumns`, `changeColumns`, `addConstraints`, or `dropConstraints`, such as `addColumns("job", { max_items: "integer" })`, which builds one `ALTER TABLE` too.

The helpers drop the entries of a record in reverse order and add them in order, both when applying and when rolling back.
List an entry after the entries it depends on, such as a generated column after the columns of its expression, or a foreign key after the unique constraint that it references.
When a step adds or drops both a foreign key and the unique constraint that it references, list both in `addConstraints` or `dropConstraints`, the unique constraint first, rather than the foreign key as `REFERENCES` in the definition of a column: `alterTable` drops constraints before columns, both when applying and when rolling back.

## Change a column

Pass `changeColumn` the column before and after the change: the `type`, `notNull`, and `default` that change, each in both states, with `default: null` for no default.
When the type of a column with a default changes, give `default` in both states even when it stays the same, so that the default is set again for the new type.
To convert the values to a new type, give the state its `using` expression:

```ts
changeColumn(
  "form",
  "position",
  { type: "text", using: "position::text", default: "''" },
  { type: "integer", using: "position::integer", default: "0" },
)
```

Applying converts the values with `using` of the second state, and rolling back with that of the first.

To change several columns of a table in one `ALTER TABLE`, pass `changeColumns` the states of each column before and after the change, so that PostgreSQL rewrites the table at most once for all changes of type:

```ts
changeColumns("form", {
  position: [
    { type: "text", using: "position::text", default: "''" },
    { type: "integer", using: "position::integer", default: "0" },
  ],
  slug: [{ notNull: false }, { notNull: true }],
})
```

The `using` of a column reads the values of the other columns before the change.

## Create a view

Define the view with `defineView`: its name, its query, and its options, if it has any.
Export the definition from the module of the migration and pass it to `createView`; a later migration that replaces or drops the view imports the definition rather than copying it:

```ts [src/migrations/0005_create_public_form.ts]
import { createView, defineMigration, defineView } from "kern-migrations"

export const publicForm = defineView("public_form", "SELECT id, name FROM form", {
  securityInvoker: true,
})

export default defineMigration(createView(publicForm))
```

## Replace the query of a view

Import the definition of the view from the migration that defined it last, define the view again, and pass both definitions to `replaceView`:

```ts [src/migrations/0006_publish_public_form.ts]
import { defineMigration, defineView, replaceView } from "kern-migrations"

import { publicForm as previousPublicForm } from "./0005_create_public_form.ts"

export const publicForm = defineView(
  previousPublicForm.name,
  "SELECT id, name FROM form WHERE published",
  previousPublicForm.options,
)

export default defineMigration(replaceView(previousPublicForm, publicForm))
```

Applying replaces the query with `CREATE OR REPLACE VIEW`, which keeps the grants, comment, and triggers of the view, and fails when the target schema has no such view.
Both definitions must give the name of the view.
Each direction also replaces the options of the view with those of its definition, so a replacement may change the options, and the previous definition must give every option that the view has.
The new query must give the columns of the view with the same names, types, and collations in the same order, and may add columns after them.
To change the columns otherwise, drop the view with `dropView` and create it again with `createView`.

Rolling back restores the previous query, which fails when the new query adds columns, since PostgreSQL cannot drop the columns of a view by replacing its query.
For such a change, pass `rollback: "recreate"`:

```ts
export const publicForm = defineView(
  previousPublicForm.name,
  "SELECT id, name, published FROM form",
  previousPublicForm.options,
)

export default defineMigration(
  replaceView(previousPublicForm, publicForm, { rollback: "recreate" }),
)
```

Rolling back then drops the view and creates it again from the previous definition.
The view loses its grants, comment, and triggers, and rolling back fails when other views depend on it.

## Create a function

Define the function with `defineFunction`: its name, its parameters by name, and the rest of the function after its parameters.
Export the definition from the module of the migration and pass it to `createFunction`; a later migration that replaces or drops the function imports the definition, so this migration never changes:

```ts [src/migrations/0004_create_add.ts]
import { createFunction, defineFunction, defineMigration } from "kern-migrations"

export const add = defineFunction(
  "add",
  {
    a: "integer",
    b: "integer",
  },
  "RETURNS integer LANGUAGE sql IMMUTABLE RETURN a + b",
)

export default defineMigration(createFunction(add))
```

Give a parameter as its type, such as `"text"`, or as an object of:

- `type`: the type of the parameter, such as `"jsonb"`;
- `mode`: `"in"`, the default, `"out"`, `"inout"`, or `"variadic"`;
- `default`: the SQL value that a call without the parameter takes, such as `"null"`.

```ts
export const enqueue = defineFunction(
  "enqueue",
  {
    task: "text",
    payload: { type: "jsonb", default: "null" },
    id: { mode: "out", type: "bigint" },
  },
  `LANGUAGE sql
  BEGIN ATOMIC
    INSERT INTO job (task, payload) VALUES (enqueue.task, enqueue.payload) RETURNING job.id;
  END`,
)
```

Rolling back drops the function by the types of its parameters, so it drops this function and keeps its overloads.
It fails when other objects depend on the function, such as a trigger.

## Replace the definition of a function

Import the definition of the function from the migration that defined it last, define the function again, and pass both definitions to `replaceFunction`:

```ts [src/migrations/0007_add_nulls.ts]
import { defineFunction, defineMigration, replaceFunction } from "kern-migrations"

import { add as previousAdd } from "./0004_create_add.ts"

export const add = defineFunction(
  previousAdd.name,
  previousAdd.parameters,
  "RETURNS integer LANGUAGE sql IMMUTABLE RETURN coalesce(a, 0) + coalesce(b, 0)",
)

export default defineMigration(replaceFunction(previousAdd, add))
```

Applying replaces the definition with `CREATE OR REPLACE FUNCTION`, which keeps the owner and grants of the function and the objects that depend on it, and fails when the target schema has no such function.
Rolling back restores the previous definition the same way.

Both definitions give the name and the parameters that the function has, with each type written the same, such as `integer` in both rather than `int` in one.
The default of a parameter may differ between them, but not whether the parameter has one, since PostgreSQL cannot remove a default.
To change what `CREATE OR REPLACE FUNCTION` cannot change, such as the types of the parameters or the return type, [recreate the function](#change-the-parameters-of-a-function).

## Change the parameters of a function

PostgreSQL changes the number or the types of the parameters of a function, or its return type, only by dropping the function and creating it again.
Pass `recreateFunction` the definitions of the function before and after the change:

```ts [src/migrations/0008_add_third_number.ts]
import { defineFunction, defineMigration, recreateFunction } from "kern-migrations"

import { add as previousAdd } from "./0007_add_nulls.ts"

export const add = defineFunction(
  "add",
  {
    ...previousAdd.parameters,
    c: { type: "integer", default: "0" },
  },
  "RETURNS integer LANGUAGE sql IMMUTABLE RETURN coalesce(a, 0) + coalesce(b, 0) + c",
)

export default defineMigration(recreateFunction(previousAdd, add))
```

It builds two steps: the first drops the function, and the second creates it again and gives it the owner and the privileges that the dropped function had.
Rolling back drops the new function and creates the previous one the same way.

A function that `dropFunction` drops and `createFunction` creates again gets the privileges of a new function instead, those of the default privileges of its owner: a grant of `EXECUTE` to a role is gone, and by default `PUBLIC` gets back the `EXECUTE` that you revoked.

When other steps must run while the function does not exist, such as a change of a table that its body depends on, put them between the two steps.
Drop a function before the functions that it calls, and create them in reverse order:

```ts
const [dropFirstJob, createFirstJob] = recreateFunction(previousFirstJob, firstJob)
const [dropNextJob, createNextJob] = recreateFunction(previousNextJob, nextJob)

export default defineMigration([
  dropNextJob,
  dropFirstJob,
  addColumn("job", "priority", "integer NOT NULL DEFAULT 0"),
  createFirstJob,
  createNextJob,
])
```

Keep both steps in one migration: the second step fails without the first.

When the function has an owner other than the role of the migration, the second step gives the function back to that owner: unless the role of the migration is a superuser, it must be able to `SET ROLE` to the owner, and the owner must have `CREATE` on the schema of the function.
When the new function has other privileges than the dropped one had, the step revokes and grants them as the owner, which requires the role of the migration to inherit the privileges of the owner, as a member of the owner does by default; otherwise the step fails.
The owner grants the privileges again, so a privilege that another role granted with its grant option becomes one that the owner granted, and revoking the grant option from that role with `CASCADE` no longer revokes it.

Recreating a function fails when other objects depend on it, such as a trigger, and does not keep its comment.

## Drop a table, column, index, constraint, sequence, view, function, or enum type

Pass a drop helper the definition of what it drops: rolling back creates it again from the definition.

Dropping a table or a column also drops its indexes and constraints.
To restore those that the definition does not describe, drop them with their own steps before it, or drop a constraint in `dropConstraints` of the same [`alterTable`](#change-several-columns-and-constraints):

```ts
export default defineMigration([
  dropIndex("form", ["slug"], { unique: true }),
  dropColumn("form", "slug", "text"),
])
```

Rolling back does not restore the values of a dropped column, so it fails for a column with `NOT NULL` and without a default when the table has rows.
To drop such a column, give it a default first: rolling back adds the column with the default, which fills the rows, and then drops the default:

```ts
export default defineMigration([
  changeColumn("form", "slug", { default: null }, { default: "''" }),
  dropColumn("form", "slug", "text NOT NULL DEFAULT ''"),
])
```

Describe each constraint once: in the definition, or apart from it, by a step of its own or in `dropConstraints`.
An index of a `PRIMARY KEY` or `UNIQUE` constraint goes with its constraint.

Rolling back a dropped sequence creates it again from its `start` rather than from its current value.

Rolling back a dropped view does not restore its grants, comment, and triggers, and rolling back a dropped function does not restore its grants and comment.

## Index names

`createIndex` names an index as PostgreSQL names an index without a name, such as `form_name_idx`, and `dropIndex` with the same arguments finds it.
Pass `name` for an index of expressions, such as `["lower(email)"]`.

`createSingletonIndex` names an index `<table>_singleton_idx`.
Pass `name` when the name that a helper gives would be longer than 63 bytes, which PostgreSQL truncates.

## Extensions

`createExtension` creates an extension unless the database has it, and rolling back keeps it, since other schemas may use it.
Create the extension in a schema of its own and list that schema in `searchPath` of the migrations, so that the migrations find it whatever schema they apply to, such as the schema of each [tenant](../orm/multiple-schemas) or the schema where [`verifyMigrations`](./testing) checks them:

```ts
createExtension("pg_trgm", { schema: "extensions" })
```

It creates the schema too when the database lacks it, and rolling back keeps the schema with the extension.
