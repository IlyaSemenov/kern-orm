# Schema Helpers

Build the steps of typical changes, such as adding a column and creating a unique index on it, with helpers; each of these helpers also builds the SQL that undoes its step:

```ts
import { addColumn, createIndex, defineMigration } from "kern-migrations"

export default defineMigration([
  addColumn("form", "slug", "text"),
  createIndex("form", ["slug"], { unique: true }),
])
```

Pass the names of tables, columns, indexes, constraints, sequences, enum types, views, functions, parameters, and triggers without quotes: helpers quote them.

Pass definitions, conditions, defaults, the columns of an index, and the queries of views as SQL, quoting a name in them where SQL needs it, such as `'"order"'`.

For a change that no helper covers, write a [step of SQL](../writing#sql-steps), or [a helper of your own](../custom-helpers) to reuse it in several migrations.

## Values and names from code

To put a value or a name from your code into the SQL of a helper, such as the default of a column, write the SQL with the [`sqlText` tag](../../database/sql#building-sql-text) and interpolate the value with `literal` and the name with `identifier`:

```ts
import { addColumn, defineMigration } from "kern-migrations"
import { literal, sqlText } from "kern-orm/db" // "kern-db" without the ORM

const defaultCompanyName = "Acme"

export default defineMigration(
  addColumn(
    "config",
    "company_name",
    sqlText`text NOT NULL DEFAULT ${literal(defaultCompanyName)}`,
  ),
)
```

## Guides

- [Tables, Columns, and Constraints](./tables): create, rename, change, and drop tables and columns, add, change, and drop constraints, and change several columns and constraints of a table in one `ALTER TABLE`.
- [Indexes](./indexes): create and drop indexes, also the singleton index that keeps a table to at most one row.
- [Sequences](./sequences): create, rename, change, and drop sequences.
- [Enum Types](./enum-types): create and drop enum types.
- [Views](./views): create, replace, and drop views.
- [Functions](./functions): create, replace, and drop functions, and change their parameters.
- [Triggers](./triggers): create and drop triggers, read their modes, and enable and disable them, also from application code.
- [Extensions](./extensions): create extensions, also in a schema of their own.

## Drop an object

Pass a drop helper the definition of what it drops, such as `dropColumn("form", "slug", "text")`: rolling back creates it again from the definition.
Rolling back does not restore what the definition does not describe, such as the values of a [dropped column](./tables#drop-a-table-column-or-constraint) or the grants of a dropped [view](./views#drop-a-view) or [function](./functions#drop-a-function).
