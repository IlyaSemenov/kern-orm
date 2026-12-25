# Common table expressions

`cte(query)` returns the rows of a query as a value, which `from` takes as it takes a declared table and a join takes as its source, and all the reads in one outermost query share a definition in `WITH`:

```ts
const totals = cte(totalsQuery)

await from(totals)
  .where(total => total.submissions.eq(from(totals).max("submissions")))
  .select("formId")
```

## A value instead of a name

A helper can create the value, read it, and return a query over it, and the statement finds the definitions by the reads.

- `query.with("totals", totalsQuery)`, as in Kysely and Orchid ORM, adds a scope of names to the types of every query.
  A query that a helper returns must then come with the names that its reads expect, and two helpers can use one name for different rows.
- `db.with(totals).select()`, as in Drizzle ORM, repeats what the statement reads.
  If the code leaves a definition out, PostgreSQL finds no table of the name, or reads another table that has it.
- A list around the query, such as `withQueries({ forms, totals }, ({ forms, totals }) => ...)`, shows the definitions side by side, as `WITH` does.
  Local variables show them so too, without repeating the names, and a list would look complete even when helpers add more definitions.
- An option of `from`, such as `from(query, { cte: true })`, would make every read a definition of its own.
- Finding equal queries in a statement and defining them once would make the plan depend on whether two parts of the code share an object.

## No query

The result has no methods of a query, and awaiting it runs nothing.
A query would have one occurrence of its rows for all its reads, so a read inside another could not tell its columns from those of the outer one.
Each `from(totals)` is an occurrence of its own.

A join makes the occurrence itself, so it takes the value without `from`, as `join({ totals }, on)`.
The reasons to [wrap a query in `from`](queries-as-sources.md#one-entry-point) there do not apply: the value has only the selected columns, and TypeScript rejects a type annotation that omits any of them.

## The start of the statement

The definitions stand at the start of the outermost query, whichever nested query reads them.

- A subquery of `EXISTS` with a `WITH` of its own cannot become a join in PostgreSQL.
- A definition at the start sees no row of a query around its reads, so a query that uses one is rejected.
  Placing such a definition in the nested query would keep the API, but the place would then depend on what the query reads ([backlog](../../../backlog/correlated-common-table-expressions.md)).

A query in SQL text has its definitions at its own start, since the text may have a `WITH`, and PostgreSQL rejects two in one query.

## The name

The compiler names a definition, as it names every source.
A name from the code would help to read a plan of `EXPLAIN`, but two helpers could choose the same one, and PostgreSQL reads an unqualified name of a table as the definition of that name.
An option for the name can be added later.
