# Views

Create a view in a migration, and replace its query or drop it in later migrations.

## Create a view

Define the view with `defineView`: its name, its query, and any of the options `checkOption`, `securityBarrier`, and `securityInvoker`.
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
The query of the previous definition must give the columns that the view has: when the view was created with `SELECT *` and the table has gained columns since, pass instead a definition whose query lists the columns of the view.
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

## Drop a view

Import the definition of the view from the migration that defined it last and pass it to `dropView`: rolling back creates the view again from it.
Its query must give the columns that the view has, as for [`replaceView`](#replace-the-query-of-a-view).

Rolling back a dropped view does not restore its grants, comment, and triggers.
