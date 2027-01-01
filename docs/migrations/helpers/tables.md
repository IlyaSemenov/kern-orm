# Tables, Columns, and Constraints

Create a table with its columns and constraints, each a SQL definition by name:

```ts
import { createTable, defineMigration } from "kern-migrations"

export default defineMigration(
  createTable(
    "form",
    {
      id: "uuid PRIMARY KEY DEFAULT gen_random_uuid()",
      name: "text NOT NULL",
      price: "integer NOT NULL",
    },
    {
      constraints: {
        form_price_check: "CHECK (price >= 0)",
      },
    },
  ),
)
```

- Tables:
  - `createTable(table, columns, options)` and `dropTable` with the same arguments; the options are `constraints` and `singleton`, which creates the [singleton index](./indexes) of the table too.
  - [`renameTable(from, to, options)`](#rename-a-table-with-its-constraints-and-indexes); the option is `renamePrefixed`.
  - [`alterTable(table, changes)`](#change-several-columns-and-constraints), which drops, changes, and adds columns, and drops and adds constraints, in one `ALTER TABLE`.
- Columns:
  - `addColumn(table, column, definition)` and `dropColumn` with the same arguments; the definition can fill the column for existing rows with an [initial default](#fill-a-new-column-for-existing-rows).
  - [`addColumns(table, columns)`](#change-several-columns-and-constraints) and `dropColumns` with the same arguments.
  - `renameColumn(table, from, to)`, which keeps the names of the constraints and indexes of the column; rename them with `renameConstraint` and [`renameIndex`](./indexes).
  - [`changeColumn(table, column, from, to)`](#change-a-column) and [`changeColumns(table, columns)`](#change-a-column).
- Constraints:
  - `addConstraint(table, name, definition)` and `dropConstraint` with the same arguments.
  - [`addConstraints(table, constraints)`](#change-several-columns-and-constraints) and `dropConstraints` with the same arguments.
  - `renameConstraint(table, from, to)`, which also renames the index of a primary key, a unique constraint, or an exclusion constraint, so such a pair needs one step.
  - `changeConstraint(table, name, from, to)`.

## Rename a table with its constraints and indexes

To rename a table together with its constraints and indexes, pass `renamePrefixed` to `renameTable`:

```ts
renameTable("form", "survey", { renamePrefixed: true })
```

It renames the constraints, indexes, and extended statistics of the table, and the sequences that its columns own, whose names start with `form_`, such as `form_slug_idx` to `survey_slug_idx`.
Rolling back renames them back.
Without the option, they keep their names.

Other names stay as they are, such as those of triggers, of foreign keys of other tables, and of `CHECK` constraints that the table inherits.

Rename the table without the option, and its objects one by one with `renameConstraint`, [`renameIndex`](./indexes), [`renameSequence`](./sequences), or a [step of SQL](../writing#sql-steps) for extended statistics, in two cases:

- A constraint, an index, a sequence, or extended statistics of the table already have a name that starts with `survey_`, which rolling back could not tell from the renamed ones.
- The new name of one of them would be longer than 63 bytes; choose a shorter one for it.

## Fill a new column for existing rows

To add a column with `NOT NULL` to a table with rows without keeping a default, pass `addColumn` the definition and the `initialDefault` that fills the column for existing rows:

```ts
addColumn("config", "company_name", {
  definition: "text NOT NULL",
  initialDefault: literal("Acme"),
})
```

Existing rows get `Acme`, and the `text NOT NULL` column has no default, so an insert must give `company_name`.
Pass a value from code with `literal(value)`, as [Values and names from code](./#values-and-names-from-code) shows, or write a SQL expression, such as `"now()"`.

`initialDefault` is the default of `ADD COLUMN`, which a second `ALTER TABLE` of the step drops, so it cannot read other columns, and the definition must give no default.
For a constant initial default, PostgreSQL can usually add the column without rewriting the table, as [its notes](https://www.postgresql.org/docs/18/sql-altertable.html#SQL-ALTERTABLE-NOTES) describe.
To fill a column from other columns, add it without `NOT NULL`, fill it with a [step of SQL](../writing#sql-steps), and then set `NOT NULL` with [`changeColumn`](#change-a-column).

`addColumns`, `dropColumns`, and the columns of `alterTable` take such a column too.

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

## Drop a table, column, or constraint

Dropping a table or a column also drops its indexes and constraints.
To restore those that the definition does not describe, drop them with their own steps before it, or drop a constraint in `dropConstraints` of the same [`alterTable`](#change-several-columns-and-constraints):

```ts
export default defineMigration([
  dropIndex("form", ["slug"], { unique: true }),
  dropColumn("form", "slug", "text"),
])
```

Rolling back does not restore the values of a dropped column: it adds the column again, which fails for a column with `NOT NULL` and without a default when the table has rows.
To drop such a column, give it an [initial default](#fill-a-new-column-for-existing-rows), with which rolling back fills the column for existing rows:

```ts
dropColumn("config", "company_name", {
  definition: "text NOT NULL",
  initialDefault: literal("Acme"),
})
```

Describe each constraint once: in the definition, or apart from it, by a step of its own or in `dropConstraints`.
An index of a `PRIMARY KEY` or `UNIQUE` constraint goes with its constraint.
