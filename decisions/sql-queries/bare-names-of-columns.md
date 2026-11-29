# Bare names of columns in SQL text

`columnNameOf(column)` takes the reference to a column of a table of `aliasOf` or of rows of `rowsOf` and returns the physical name of the column, quoted, without the alias, for the places where PostgreSQL rejects a qualified name: the column list of `INSERT`, a target of `SET`, the columns of `ON CONFLICT`, and the name after `AS` that gives the rows of a common table expression a column.

```ts
const j = aliasOf(db.job, "j")

await db.$query`
  INSERT INTO ${j} (${columnNameOf(j.id)}, ${columnNameOf(j.runAt)}) VALUES (${id}, now())
  ON CONFLICT (${columnNameOf(j.id)}) DO UPDATE SET ${columnNameOf(j.runAt)} = excluded.${columnNameOf(j.runAt)}
  WHERE ${j.lockedBy.isNull()}
`
// SQL: INSERT INTO "job" AS "j" ("id", "run_at") VALUES ($1, now())
//      ON CONFLICT ("id") DO UPDATE SET "run_at" = excluded."run_at" WHERE ("j"."locked_by" IS NULL)
```

Types do not tell such a reference from another expression, so it rejects at runtime an expression whose node is not that of such a reference, such as a reference of the callbacks of queries or `j.id.add(1)`.

## Not a reference rendered by its place in the text

`INSERT INTO ${j} (${j.id}, ${j.runAt})` would need no function if a reference rendered as the bare name where PostgreSQL takes one, by the text before it.
One statement takes both forms of a column side by side, `SET ${columnNameOf(j.runAt)} = ${j.runAt} + interval '1 hour'`, so the place would be read from the SQL around each value, which kern-orm does not parse: the text may be any SQL, the place may be in another fragment that a function builds, and a misread place would render a valid but different statement.
A reference renders the same wherever it is interpolated.

## A function rather than a member

A member of the alias, such as `j.$names.runAt`, or of the reference, such as `j.runAt.columnName`, needs no import and is found by completion.
The references are the only own properties of an alias, under the keys of the columns, so a member of the alias would take a key that a column could have, as [the references of an alias](aliases-of-tables.md#references-as-the-properties-of-the-alias) do not.
A reference is an expression whose members are the operators of its type, which a custom type names, so a member could take the name of an operator, and its type is that of the reference of the callbacks of queries, where the member would have no use.

## A reference rather than a table and a key

`columnNameOf(db.job, "runAt")` names a column of a table without an alias, such as in `INSERT INTO ${db.job} (...)`, and types check the key by the table.
A statement that reads the columns of its table or rows already has the value of `aliasOf` or `rowsOf`, so the reference writes each name from that one value, rather than repeating its table or declaration and a key.
An insert that only needs the names of its columns still calls `aliasOf` for the references, even when its table is `db.job`, as in `INSERT INTO ${db.job} (${columnNameOf(j.runAt)})`.

## A function rather than a name typed on each column

`identifier(job.columns.runAt.attributes.name)` would need no new function if `attributes.name` were typed as a string for a column of a declaration, as it holds one at runtime, rather than `string | undefined`.
It would narrow the type of every column of every declaration, such as by a parameter of `Column` or an intersection of its attributes, whose cost to type-check is not measured, and code of a `Db` would read the name from the declaration of the schema rather than from the value that the statement interpolates.

## The name `columnNameOf`

`nameOf(j.runAt)` is shorter in a list of names and reads as `aliasOf` and `rowsOf` do.
`nameOf(j)` would then be expected to give a name too, of the table or of the alias, which a bare alias for the text, such as in `RETURNING j.*`, could want, and `nameof` of C# gives the name in code, here the key `runAt`, rather than `run_at`.
`columnName(j.runAt)` is the name of the method of a column that sets its physical name, which this function reads.
