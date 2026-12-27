# Custom Migration Helpers

To build steps that the [helpers](./helpers/) do not cover, such as comments of tables, write a function that returns a step.
Build the SQL text with the [`sqlText` tag](../database/sql#building-sql-text), using `identifier` for names and `literal` for string values.

```ts [src/migration-helpers.ts]
import type { MigrationStep } from "kern-migrations"
import { identifier, literal, sqlText } from "kern-migrations"

export function addTableComment(table: string, comment: string): MigrationStep {
  return {
    up: sqlText`COMMENT ON TABLE ${identifier(table)} IS ${literal(comment)}`,
    down: sqlText`COMMENT ON TABLE ${identifier(table)} IS NULL`,
  }
}
```

Use it in migrations as a built-in helper:

```ts [src/migrations/0003_comment_form.ts]
import { defineMigration } from "kern-migrations"

import { addTableComment } from "../migration-helpers.ts"

export default defineMigration(addTableComment("form", "Forms that tenants publish"))
```

Do not change the SQL that a helper builds once a migration uses it: a new database, such as one for a new tenant, runs the migration with the helper again and must get the same result.
To change what a helper does, add a new helper or option.
Change its SQL only to fix arguments for which it fails or does other than they describe.

## Undo a step

To build a helper that undoes what another one does, pass its step to `invertStep`, which swaps `up` and `down`, also those of [`outsideTransaction`](./outside-transaction#your-own-changes-outside-a-transaction):

```ts
import { invertStep } from "kern-migrations"

export function dropTableComment(table: string, comment: string): MigrationStep {
  return invertStep(addTableComment(table, comment))
}
```

## Combine steps

To combine several steps into one, such as adding a column with an index on it, pass them to `combineSteps`: its `up` runs theirs in order, and its `down` runs theirs in reverse order.
When one of them is [irreversible](./writing#sql-steps), so is the combined step.
Steps with changes [outside a transaction](./outside-transaction#your-own-changes-outside-a-transaction) combine by the same rule as in one migration.

```ts
import type { MigrationStep, SqlInput } from "kern-migrations"
import { addColumn, combineSteps, createIndex } from "kern-migrations"

export function addIndexedColumn(
  table: string,
  column: string,
  definition: SqlInput,
): MigrationStep {
  return combineSteps(addColumn(table, column, definition), createIndex(table, [column]))
}
```
