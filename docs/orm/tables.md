# Tables

Declare each table of the database with `declareTable`, giving its name and columns:

```ts
import { declareTable } from "kern-orm"
import * as t from "kern-orm/types"

export const form = declareTable("form", {
  id: t.uuid.primaryKey(),
  name: t.text,
  published: t.boolean,
})
```

The declarations describe tables without creating or changing them: create and change them with SQL or [migrations](../migrations/getting-started), and check in a test that they [match the database](./testing#tables-that-match-the-database).

Put the tables in a [schema](./schemas), then query them through your application's `db`:

```ts
import { db } from "#db"

const forms = await db.form.where({ published: true }).select("id", "name")
// forms: { id: string; name: string }[]
```

See [Queries](./queries/) for selecting, filtering, and changing records.

To keep a table to one row, such as the settings of an application, see [Singleton Tables](./singleton-tables).
To mark deleted records instead of deleting their rows, see [Soft Delete](./soft-delete).
To read a PostgreSQL view, see [Views](./views).
To query a table of another PostgreSQL schema, see [Tables of several PostgreSQL schemas](./schemas#tables-of-several-postgresql-schemas).

## Columns

Give each column a [type](./types), followed by its attributes:

```ts
export const field = declareTable("form_field", {
  id: t.uuid.primaryKey().hasDefault(),
  formId: t.uuid,
  label: t.text,
  hint: t.text.nullable(),
})
```

Column attributes set what belongs to the table:

- `.primaryKey()` and `.unique()` mark a [key](#keys) of the table.
- `.hasDefault()` lets [inserts](./queries/mutations#inserting) omit a column that the database fills in, such as by `DEFAULT` or an identity.
- `.default(value)` lets inserts omit the column and inserts `value` instead; see [Defaults in code](#defaults-in-code).
- `.defaultOnUpdate(value)` sets the column in each update that sets other columns but not this one; see [Defaults of updates](#defaults-of-updates).
- `.columnName(name)` sets the name of the column in the database; see [Column names](#column-names).

Changes of the type, such as [`nullable`](./types#nullable-values) and [`transform`](./types#deriving-types), come before column attributes: `t.text.nullable().unique()`.
Types and columns are immutable, so you can reuse them across tables, such as with [presets](./types#presets).

### Defaults in code

To fill in a column in your application rather than in the database, pass its default to `.default()`: a value, a [`sql` fragment](./queries/sql-fragments), or a function that returns one.

```ts
import { randomUUID } from "node:crypto"

import { declareTable, sql } from "kern-orm"
import * as t from "kern-orm/types"

export const task = declareTable("task", {
  id: t.uuid.primaryKey().default(() => randomUUID()),
  state: t.text.default("draft"),
  dueAt: t.timestamptz.default(() => (isUrgent() ? sql`now()` : sql`now() + interval '1 day'`)),
})
```

kern-orm calls the function for each record that omits the column, each time the insert runs.
The database needs no default of its own for such a column.

### Defaults of updates

To keep a column up to date on every change of a record, such as the time of its last change, pass its value to `.defaultOnUpdate()`: a value, a [`sql` fragment](./queries/sql-fragments), or a function that returns one.

```ts
import { declareTable, sql } from "kern-orm"
import * as t from "kern-orm/types"

export const form = declareTable("form", {
  id: t.uuid.primaryKey().hasDefault(),
  name: t.text,
  createdAt: t.timestamptz.hasDefault(),
  updatedAt: t.timestamptz.hasDefault().defaultOnUpdate(sql`now()`),
})
```

kern-orm sets the column in each [update](./queries/mutations#updating) that sets other columns but not this one.
`upsert`, `merge`, and `onConflict(...).update()` also set it when they [update an existing record](./queries/mutations#records-that-already-exist), unless the column is part of the conflict key.
A value that the update gives for the column takes precedence.
When an update uses the default, kern-orm calls the function once while building the statement, also when no record matches.

An update without values to set, such as of a request that changes nothing, does not set the column either: it changes no record.
To mark a record as changed without other changes, set the column explicitly, such as ``update({ updatedAt: sql`now()` })``.

`.defaultOnUpdate()` does not let inserts omit the column: mark it with `.hasDefault()` when the database declares a default, such as `DEFAULT now()`, or give it ``.default(sql`now()`)`` to insert it from kern-orm.

To declare such columns once for every table, make them a [preset](./types#presets), such as `timestamps`.

## Keys

Mark the primary key column with `primaryKey()` and each column of unique values with `unique()`:

```ts
export const user = declareTable("user", {
  id: t.uuid.primaryKey(),
  email: t.text.unique(),
})
```

List the columns of a key of several columns in the options of `declareTable`:

```ts
export const membership = declareTable(
  "membership",
  {
    userId: t.uuid,
    groupId: t.uuid,
    position: t.integer,
  },
  {
    primaryKey: ["userId", "groupId"],
    unique: [["groupId", "position"]],
  },
)
```

A column of a nullable type cannot be part of the primary key.

If the unique index of a key leaves out the records with `NULL` in a column of the key, declare its condition with `notNull`.
For example, a form can accept anonymous submissions while each signed-in user submits it only once:

```sql
CREATE UNIQUE INDEX ON submission ("formId", "userId") WHERE "userId" IS NOT NULL;
```

```ts
import { declareTable, notNull } from "kern-orm"
import * as t from "kern-orm/types"

export const submission = declareTable(
  "submission",
  {
    id: t.uuid.primaryKey(),
    formId: t.uuid,
    userId: t.uuid.nullable(),
  },
  {
    unique: [{ columns: ["formId", "userId"], where: { userId: notNull } }],
  },
)
```

Use this form even for a key of one column, instead of `unique()`.
Queries take such a key as any other, and [`onConflict` and `upsert`](./queries/mutations#records-that-already-exist) add its condition to the conflict target, since PostgreSQL does not find the index without it.

In a table with [soft delete](./soft-delete), a unique index can leave out the deleted records, such as to let a new form take the slug of a deleted one.
Declare its condition with `null` for the column of `softDelete`:

```sql
CREATE UNIQUE INDEX ON form (slug) WHERE "deletedAt" IS NULL;
```

```ts
export const form = declareTable(
  "form",
  {
    id: t.uuid.primaryKey().hasDefault(),
    slug: t.text,
    name: t.text,
    deletedAt: t.timestamptz.nullable(),
  },
  {
    softDelete: "deletedAt",
    unique: [{ columns: ["slug"], where: { deletedAt: null } }],
  },
)
```

See [Reusing the keys of deleted records](./soft-delete#reusing-the-keys-of-deleted-records) for the queries by such a key.
For an index with both conditions, list both, such as `where: { userId: notNull, deletedAt: null }`.

Other conditions cannot be declared, so do not declare a key that is unique only among some other records, such as those of a status.

Declare the keys that the database guarantees, such as by a constraint, a unique index, or the query of a view: [relations](./schemas#relations) and [`find` and `findBy`](./queries/selecting#record-by-key) rely on them, and a query of a relation `one` fails when it finds several records.

## Column names

A column is named after its key.
Use a [naming convention](#naming-conventions) for snake case, or set the name of a single column with `columnName`:

```ts
export const field = declareTable("form_field", {
  id: t.uuid.primaryKey(),
  formId: t.uuid,
  label: t.text.columnName("title"),
})
```

A column that you reuse from another table or view, such as `field.columns.formId`, is named after its key in each table or view that reuses it, whatever its name in the other one.
To keep the name of the source column, call `columnName` on the reused column:

```ts
export const fieldArchive = declareTable("form_field_archive", {
  id: t.uuid.primaryKey(),
  archivedFormId: field.columns.formId, // archivedFormId
  label: field.columns.label.columnName("title"),
})
```

::: details Columns whose names start with `$` or are `*`
kern-orm reserves such keys, so declare the column under another key and pass its name to `columnName`, such as `price: t.numeric.columnName("$price")`.
:::

### Naming conventions

To use snake case for table and view columns, such as `form_id` for `formId`, export both functions from one factory:

```ts
// db/table-factory.ts
import { createTableFactory, toSnakeCase } from "kern-orm"

export const { declareTable, declareView } = createTableFactory({ columnName: toSnakeCase })
```

```ts
import * as t from "kern-orm/types"

import { declareTable } from "./db/table-factory"

export const field = declareTable("form_field", {
  id: t.uuid.primaryKey(),
  formId: t.uuid, // form_id
  createdAt: t.timestamptz, // created_at
})
```

The factory's `declareView` applies the same conversion, so `formId: t.uuid` reads `form_id` in a view as well.
It names a column that you reuse from another table or view too, such as `archived_at` for `archivedAt: field.columns.createdAt`.

The factory also returns `declareRows`, which declares the rows of a [common table expression](./queries/sql-tables#columns-of-common-table-expressions-and-derived-tables) of a SQL statement: it applies the conversion to the columns that have no name, and a column that you reuse from a table or view keeps its name.

A run of capital letters is one word, such as `user_id` for `userID` and `json_data` for `JSONData`, and digits stay in their word, such as `line2`.
`columnName` overrides the derived name of a column, such as `t.text.columnName("line_2")`.

For another convention, pass your own function, which gets the key of a column that the factory names and returns its name:

```ts
export const { declareTable, declareView } = createTableFactory({
  // personCategoryId for person_category_id
  columnName: key => key.replace(/_(.)/g, (_, letter: string) => letter.toUpperCase()),
})
```

## Computed columns

To select, filter, and sort by the same SQL expression in many queries, declare it once as a computed column.
For example, read the kind of a field from its JSON settings:

```ts
export const field = declareTable(
  "form_field",
  {
    id: t.uuid.primaryKey(),
    formId: t.uuid,
    label: t.text,
    config: t.jsonb.of<{ kind: string }>(),
  },
  {
    computed: {
      kind: field => field.config.getText("kind"),
    },
  },
)
```

Then use it in queries like any other column:

```ts
const fields = await db.field
  .select("id", "kind")
  .where(field => field.kind.in(["text", "choice"]))
  .orderBy("kind", "label")
// fields: { id: string; kind: string | null }[]
```

To find records by its value, call `where({ kind: "choice" })`.

`select("*")` leaves computed columns out; add them by their keys, as in `select("*", "kind")`.

The function in `computed` receives the columns of the table and returns an expression built with [operators](./queries/operators), [functions](./queries/expressions), or a [`sql` fragment](./queries/sql-fragments) with a type.
It cannot use relations or other computed columns.

### Values of other tables

To compute a column from other tables, such as the number of fields of a form, return a [query of one value](./queries/expressions#values-of-other-queries) that starts with `from`:

```ts
import { declareTable, from } from "kern-orm"

export const form = declareTable(
  "form",
  {
    id: t.uuid.primaryKey(),
    name: t.text,
  },
  {
    computed: {
      fieldCount: form =>
        from(field)
          .where(field => field.formId.eq(form.id))
          .count(),
    },
  },
)

const forms = await db.form.select("name", "fieldCount").orderBy({ fieldCount: "desc" })
// forms: { name: string; fieldCount: number }[]
```

::: details Tables that read each other
If `field` also has a computed column that reads `form`, TypeScript cannot infer the types of the two tables from each other.
Declare the return type of one of the functions, and end its query with `expr()`:

```ts
import type { Expression } from "kern-orm"
import { declareTable, from } from "kern-orm"

export const form = declareTable(
  "form",
  {
    id: t.uuid.primaryKey(),
    name: t.text,
  },
  {
    computed: {
      fieldCount: (form): Expression<number> =>
        from(field)
          .where(field => field.formId.eq(form.id))
          .count()
          .expr(),
    },
  },
)
```

:::

### Values from code

To compute a column with a value of your application, such as the time zone of the current user, read the value inside the function:

```ts
import { declareTable, sql } from "kern-orm"

export const submission = declareTable(
  "submission",
  {
    id: t.uuid.primaryKey(),
    createdAt: t.timestamptz,
  },
  {
    computed: {
      createdOn: submission =>
        sql(t.date)`(${submission.createdAt} at time zone ${getTimeZone()})::date`,
    },
  },
)
```

kern-orm calls the function each time that you use the column, so `getTimeZone` can return the time zone of the current request, such as from an `AsyncLocalStorage`.
The value must stay the same while you build one query.

### Grouping by computed columns

To count the fields of each kind, pass the key of the computed column to [`groupBy`](./queries/aggregates#grouping):

```ts
import { count } from "kern-orm"

const kinds = await db.field.select("kind", () => ({ fields: count() })).groupBy("kind")
// kinds: { kind: string | null; fields: number }[]
```

::: details Columns with interpolated values or queries
PostgreSQL rejects some queries grouped by a column that interpolates a value, such as the time zone of `createdOn`, or holds a query, such as `fieldCount`:

- To sort the groups by the column, also select it.
- To filter the groups by the column in `having`, select it and take it from the second parameter of the callback, as in `having((submission, selected) => selected.createdOn.gt(date))`.
  In the function of the column, interpolate the values with [`param`](./types#types-in-queries), such as `${param(t.text, getTimeZone())}` instead of `${getTimeZone()}`.
  A column that holds a query cannot be used in `having`.

Write constants in the text of a `sql` fragment, such as `->> 'kind'` rather than `->> ${"kind"}`, so that these rules do not apply to them.

:::

### Indexes of computed columns

To let PostgreSQL find or sort records by a computed column with an index, create an index of the same expression:

```sql
CREATE INDEX ON form_field ((config ->> 'kind'));
```

PostgreSQL uses the index only for the same expression as in the query, so [check the plan](./testing#plans-of-queries) of the query in a test.
A column computed from other tables cannot have an index.
