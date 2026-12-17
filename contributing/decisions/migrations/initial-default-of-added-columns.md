# `initialDefault` of an added column

A column that a helper adds, such as `addColumn`, or adds again on rollback, such as `dropColumn`, can give `initialDefault`, the SQL expression of the value of existing rows, which the column does not keep as its default:

```ts
addColumn("config", "company_name", {
  definition: "text NOT NULL",
  initialDefault: "'Acme'",
})
```

```sql
ALTER TABLE "config" ADD COLUMN "company_name" text NOT NULL DEFAULT 'Acme'
;
ALTER TABLE "config" ALTER COLUMN "company_name" DROP DEFAULT
```

The column is an object of its definition and its options in place of the definition, in every helper that adds or drops columns, also in the records of `addColumns`, `dropColumns`, and `alterTable`.

The design gives up filling a column from other columns: `initialDefault` is a default of `ADD COLUMN`, which cannot read them, so such a column needs three steps, an `addColumn` without `NOT NULL`, a step of `UPDATE`, and a `changeColumn` that sets `NOT NULL`.
It also gives up a step of one statement: the default is dropped by a second `ALTER TABLE`.

## A backfill by `UPDATE`

The option could be `backfill`, an expression that an `UPDATE` after `ADD COLUMN` writes into every row, before an `ALTER TABLE` that sets `NOT NULL`, given as an option of its own since the definition could not hold `NOT NULL` before the update:

```ts
addColumn("user", "full_name", {
  definition: "text",
  backfill: "first_name || ' ' || last_name",
  notNull: true,
})
```

It would read other columns and run subqueries, and its name is the usual term of migrations.
For a constant, it would write a new version of every row, run the triggers of `UPDATE`, and scan the table again for `SET NOT NULL`, all under the lock of `ALTER TABLE`, where a constant default of `ADD COLUMN` usually spares a rewrite of the table.

## A name of the option

`fill` and `backfill` name the intent, filling the rows, but suggest any expression of a row, such as one of other columns.
`initialDefault` names the rules that the expression follows, those of a default.

## An argument of options

`addColumn` could take the options as a fourth argument after a definition of a string, such as `addColumn(table, column, "text NOT NULL", { initialDefault: "''" })`.
The records of `addColumns` and `alterTable` would then need another form for a column with options, so one convention would describe a column in a helper of one column and another in a record.

## `SET DEFAULT NULL` in the same statement

`DROP DEFAULT` fails in the `ALTER TABLE` that adds the column, since PostgreSQL runs it before it adds columns.
`SET DEFAULT NULL`, which PostgreSQL runs after, would keep one statement in a step:

```sql
ALTER TABLE "config" ADD COLUMN "company_name" text NOT NULL DEFAULT 'Acme', ALTER COLUMN "company_name" SET DEFAULT NULL
```

PostgreSQL stores no default for `NULL` of a column of a type, but keeps an explicit `NULL` default on a column of a domain with a default of its own, which would replace the default of the domain, so that an insert without the column fails on `NOT NULL`.
The second statement changes only the catalog, in the transaction and under the lock of the first.
