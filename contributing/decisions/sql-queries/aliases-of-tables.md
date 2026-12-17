# Aliases of tables in SQL text

`aliasOf(table, alias)` returns the table under an alias of SQL text: interpolated, it names the table with the alias, its property of each column is a typed reference qualified by the alias, and `columnsOf` takes it for the select list.

```ts
const j = aliasOf(db.job, "j")
const claimed = columnsOf(j, ["id", "task"])

await db.$query`
  UPDATE ${j} SET locked_by = ${worker}
  WHERE ${j.lockedBy.isNull()} AND ${j.runAt} <= now()
  RETURNING ${claimed}
`.select({
  claimed,
})
// SQL: UPDATE "job" AS "j" SET locked_by = $1 WHERE ("j"."locked_by" IS NULL) AND "j"."run_at" <= now() RETURNING "j"."id" AS "j__id", ...
```

## A function rather than a method of a table

`db.job.as("j")` needs no import and is found by completion on the table.
A method of a query takes a name that a query of joins would also want for an alias of its source, with another result, and a declaration of a table, which code without a `Db` passes, has no methods.
`aliasOf` takes both, as `columnsOf` does.

## References as the properties of the alias

The references are the own properties of the alias under the keys of the columns, as the references of the callbacks of queries are, rather than under a member such as `j.columns.runAt` or `j.$.runAt`.
The alias then has no method of a string key, which a column could take: `columnsOf(j, keys)` gives its select list, rather than `j.columns(keys)` or `j.$columns(keys)`.

## No `alias` option of `columnsOf`

`columnsOf(table, keys, { alias })` for a plain table, beside `columnsOf(aliasOf(table, "j"), keys)`, is shorter for a statement that selects the columns of a table under an alias and writes no condition with them, and keeps the calls written before `aliasOf`.
It gives up a single way to give the columns their alias: the same columns would take two forms, and a statement that starts to write conditions with them would change one form into the other, so `columnsOf` takes the alias only from the table of `aliasOf`.

## Prior art

- Drizzle ORM: `alias(table, "parent")` gives the columns of the table qualified by the alias in `sql` ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/sql/sql.ts#L195-L208)), and the alias interpolated alone names only the alias, `"parent"`, so SQL text names the table itself ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/sql/sql.ts#L258-L271)).
- Kysely: `eb.ref("r.state")` of a query of `selectFrom("job as r")` is a reference typed by the sources of the query, which `sql` interpolates ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/expression/expression-builder.ts#L422-L482)), whereas `sql.ref` takes any string ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/raw-builder/sql.ts#L140-L190)).
