# Named rows of SQL text

`declareRows(definitions)` declares the columns of rows that a statement of SQL text names, such as those of a common table expression or of a derived table, and `rowsOf(rows, name)` returns them under the name that the statement gives them: interpolated, it is the name alone, and its property of each column is a typed reference qualified by the name.

```ts
const { declareRows } = createTableFactory({ columnName: toSnakeCase })

const failedJob = declareRows({
  ...job.columns,
  failedClaimId: t.bigint,
})

function insertFailuresSql(failed: NamedRows<typeof failedJob>) {
  return sql`INSERT INTO ${db.failure} (task, claim_id) SELECT ${failed.task}, ${failed.failedClaimId} FROM ${failed}`
}

const s = rowsOf(failedJob, "s")

await db.$query`
  WITH ${s} AS (
    UPDATE ${db.job} SET state = 'failed' WHERE id = ${id}
    RETURNING *, ${claimId}::bigint AS failed_claim_id
  )
  ${insertFailuresSql(s)}
`
// SQL: WITH "s" AS (UPDATE "job" ... RETURNING *, $2::bigint AS failed_claim_id)
//      INSERT INTO "failure" (task, claim_id) SELECT "s"."task", "s"."failed_claim_id" FROM "s"
```

The declaration states the columns that the statement is expected to give the rows, and nothing checks it against the text.

## A declaration rather than a table with extra columns

One function of a table, a name, and extra columns, `rowsOf(job, "s", { failedClaimId: t.bigint })`, writes the common case, the rows of a table with a column or two more, in one call, and needs no declaration.
It gives up rows of no table, such as those of a common table expression that selects from several tables or computes every column, which then need a table declared for them.
`declareRows` takes the columns of a table by a spread, so the common case stays one declaration, which several statements and the functions that build their parts share, and whose type a function names for the rows that it takes.

## Not a view under an alias

`aliasOf(declareView("s", columns), "s")` with the name of the view left out of the SQL needs no new declaration.
A view is a named object of a PostgreSQL schema: a schema, `from`, and `columnsOf` take it, and SQL text interpolates it with its schema, so rows declared as a view could be queried as a table that does not exist, and the name of the view would repeat the alias or mean nothing.
`declareView` also rejects a column with a key or a default, so the spread of the columns of a table, `...job.columns`, would need each such column declared again.
Declared rows have no name, a schema, `from`, and `columnsOf` reject them, and `declareRows` drops the key and the default of a column.

## A function of its own rather than `aliasOf`

`aliasOf(failedJob, "s")`, by an overload or by an option such as `{ rows: true }`, keeps one function for every source that SQL text names, which a statement of several common table expressions and tables writes side by side.
The two results mean different things: a table of `aliasOf` is an object of the database under an alias that the value introduces, `"job" AS "s"`, whereas named rows are no object of the database, and their value is the name itself, `"s"`, also where the statement defines it, `WITH "s" AS`.
One function would return a value of either meaning by the type of its argument, and their types already differ, as below.
`rowsOf` also leaves the signature of `aliasOf` as it is: written as two overloads, the first alias of each table of a program cost 125 instantiations to type-check instead of 29, and the columns of two tables under aliases in one statement 462 instead of 210, a cost of the form of the overloads rather than of the design, which did not decide.

It gives up the reading of a second name as an alias: `r` of `FROM ${returned} AS ${r}` is an alias of the common table expression, and is created from the declaration, `rowsOf(failedJob, "r")`, as `returned` is.

## Two types rather than one

One type for a table under an alias and for named rows, such as `SourceAlias<Columns>`, lets a function take either.
The two interpolate differently, `"job" AS "s"` and `"s"`, so a function that writes `WITH ${source} AS (...)`, or `UPDATE ${source}`, is correct for one of them only, and one type would let a call pass the other.
`TableAlias` and `NamedRows` are not assignable to each other, and a function that is correct for both, such as one that reads `FROM ${source}` and columns that both have, types its parameter as their union.

## References apart from the list of `RETURNING`

`columnsOf(s, "*")` of named rows could give both the references and the list that the common table expression returns, so that the declaration and the text could not differ.
The list of a common table expression is not that of the columns of its rows: it computes columns that are not of its table, such as `${claimId}::bigint AS failed_claim_id`, from expressions that only the statement knows, and names every column by its physical name rather than by the result names that `columnsOf` gives the columns of a record.
`columnsOf` also selects a column of a type with a read expression by that expression, whose value, and for some types its PostgreSQL type, differs from that of the column, such as text for the timestamp of `timestamptzPortable`, so the next common table expression would not read the column that the rows declare, whatever name the list gives it.
`columnsOf` therefore takes no declared rows; reading such rows as a record of a result is [deferred](../../../backlog/columns-of-declared-rows-in-results.md), not ruled out.

## Names of reused columns kept

`declareRows` keeps the physical name of a column that has one, whereas [a table or view names every column again](../schemas/physical-names-of-declared-columns.md).
Naming again fits a table, whose columns under new keys are new columns, and would break the common case of rows: `...job.columns` in rows declared without the naming convention of the table would read `runAt` rather than `run_at`, which `RETURNING *` returns.
It gives up one rule for every declaration: a column under a new key, such as `claimedAt: job.columns.runAt`, reads `run_at` in declared rows, whereas a table of the factory of `toSnakeCase` above names it `claimed_at`, so a column that the text renames must be declared by its type, `claimedAt: t.timestamptz`, or named with `columnName`.
