# Schema Helpers

Build the steps of typical changes, such as adding a column and creating a unique index on it, with helpers; each of these helpers also builds the SQL that undoes its step:

```ts
import { addColumn, createIndex, defineMigration } from "kern-migrations"

export default defineMigration([
  addColumn("form", "slug", "text"),
  createIndex("form", ["slug"], { unique: true }),
])
```

Pass the names that a helper takes as arguments, such as `table` and `column` of `addColumn(table, column, definition)`, without quotes: helpers quote them.

Pass definitions, conditions, defaults, the columns of an index, and the queries of views as SQL, which helpers write as it is, so quote a name in it where SQL needs it, such as `'"order"'` among the columns of `createIndex`.

For a change that no helper covers, write a [step of SQL](../writing#sql-steps), or [a helper of your own](../custom-helpers) to reuse it in several migrations.

## Values and names from code

Where a helper takes SQL, pass `literal(value)` for a value from your code, such as a default, and `identifier(name)` for a name:

```ts
import { addColumn, defineMigration, literal } from "kern-migrations"

const defaultCompanyName = "Acme"

export default defineMigration(
  addColumn("config", "company_name", {
    definition: "text NOT NULL",
    initialDefault: literal(defaultCompanyName),
  }),
)
```

`kern-migrations` exports `literal`, `identifier`, `sqlText`, `sql`, `joinSql`, and `unsafeSql` of [kern-db](../../database/sql), whose fragments its helpers take.
A helper takes SQL as a string or as a fragment without parameters.
To write values and names into a longer SQL expression or definition, compose it with the [`sqlText` tag](../../database/sql#building-sql-text), interpolating a value with `literal` and a name with `identifier`, such as `` sqlText`text NOT NULL DEFAULT ${literal(defaultCompanyName)}` ``.

## Guides

- [Tables, Columns, and Constraints](./tables): create, rename, change, and drop tables and columns, add, rename, change, and drop constraints, and change several columns and constraints of a table in one `ALTER TABLE`.
- [Indexes](./indexes): create, rename, and drop indexes, also the singleton index that keeps a table to at most one row.
- [Sequences](./sequences): create, rename, change, and drop sequences.
- [Enum Types](./enum-types): create and drop enum types.
- [Views](./views): create, replace, and drop views.
- [Functions](./functions): create, replace, and drop functions, and change their parameters.
- [Triggers](./triggers): create and drop triggers, read their modes, and enable and disable them, also from application code.
- [Extensions](./extensions): create extensions, also in a schema of their own.

## Drop an object

Pass a drop helper the definition of what it drops, such as `dropColumn("form", "slug", "text")`: rolling back creates it again from the definition.
Rolling back does not restore what the definition does not describe, such as the values of a [dropped column](./tables#drop-a-table-column-or-constraint) or the grants of a dropped [view](./views#drop-a-view) or [function](./functions#drop-a-function).
