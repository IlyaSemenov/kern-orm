# Columns of joined sources

`join` and `leftJoin` take an object of one source, whose key names it, and give its columns to the callbacks of the query under `$joined`:

```ts
const submissions = await db.submission
  .join({ form: db.form }, submission => submission.$joined.form.id.eq(submission.formId))
  .orderBy(submission => submission.$joined.form.name)
  .select("id", submission => ({
    formName: submission.$joined.form.name,
  }))
```

## Columns under `$joined`

`$joined` is a member of the references, as [`$through`](../schemas/many-to-many-relations.md#columns-of-the-join-table) is, whose name no column or relation can take, so a joined source never hides a column or a relation of the table.
Every callback reads the sources in one way, and a helper of the table applies to a query with joins, since the table of the query stays the same.

- A second parameter of the callbacks, as in `(submission, { form }) => ...`, would be shorter to read, and a destructured name would stand for the source.
  But `having` and `orderBy` already have the selected fields there, so the sources would be the second parameter of some callbacks and the third of others.
- The sources as members of the references themselves, as in `submission.form.name`, would be the shortest.
  But a source would hide a relation or a column of its name, such as the relation `form` of a submission, and references returned or spread in `select` would select the sources too.
- Names such as `"form.name"`, as Kysely and Orchid ORM take, would let column keys and object conditions name the columns of the sources.
  But every method that takes column keys would check its keys against the columns of every source, a cost for every query, and the result would need a key for each column of the same name.

In types, the columns of the sources are in the `refs` of the schema context, which the callbacks already intersect with their references for `$through`, so the state of a query has no new part: of the 122 counts of `bench:types` other than those of joins, 116 did not change, and those of 6 helpers grew by at most 1.3%.
A query of `where` and `select` with a callback took 813 instantiations without a join, 1146 with `join`, and 1475 with `leftJoin`.

The state holds the tables of the sources rather than their queries, since an emitted declaration of a query with joins would otherwise repeat the whole type of the query of each source.

## An object of one source

The key names the source at the call, in the form in which `$select` takes its fields, so that a query can join one table twice without an alias of the table declared apart.

- A name as the first argument, as in `join("form", db.form, on)`, would give the same types.
  But three positional arguments read worse, and the name would look like a key of the schema.
- An alias of the table, as in `const next = alias(field, "next")` of Drizzle ORM, would need no `$joined`, since the callbacks would read the columns of the alias itself.
  But the types could not tell that a left join makes its columns nullable, except in the result of `select`, and nothing would tell a source that the query does not join before the statement is compiled.
- An object of several sources would need a condition for each, or one condition of them all, and the order of its keys would be the order of the joins.
  Types reject it, so that a call joins one source by one condition.

## A callback for `LATERAL`

A source that reads the rows before it comes from a callback, which receives the references that the condition does, apart from the source itself:

```ts
await db.form
  .leftJoin(form => ({
    latest: from(form.submissions.orderBy({ createdAt: "desc", id: "desc" }).limit(3).select("id")),
  }))
  .select("id", form => ({
    submissionId: form.$joined.latest.id,
  }))
```

The callback alone gives the query access to the row, so it also tells that the source is `LATERAL`.
The rows of [`cte`](common-table-expressions.md) themselves are the exception: PostgreSQL rejects `LATERAL` before a name, and their definition cannot read the row.

- Methods of their own, such as `leftJoinLateral` of Kysely and Drizzle ORM, would name the SQL.
  But they would add a method for each kind of join, which would take the same arguments as `join` with a callback.
- `LATERAL` only for a query that reads the row, as Orchid ORM chooses it by the clauses of the query, would make the SQL depend on what a helper in the callback reads.

The condition is optional after a callback, since its query usually matches the rows itself, and `TRUE` would only repeat that in every such join.
Without a condition, a query that does not read the row joins all its rows to each row, but a required `TRUE` would not prevent that either.
A join of an object requires a condition, since its source cannot read the row.

## The condition

The condition is a Boolean expression, a query of one Boolean value, or a callback that returns either.
An object of column values would be ambiguous, since its key could name a relation of the table or a joined source; `matches(submission.$joined.form, { published: true })` names the source that it matches.

A condition taken from a relation, such as `join("form")` of Orchid ORM, would not repeat the keys that the schema has.
It can be added beside the object of a source when applications repeat the condition of a relation in their joins.

## Joins after a limit

`join` applies to a query of many rows, also after `limit`, `offset`, and `distinctOn`, and gives the same SQL before and after them, as `where` does: they are clauses of one `SELECT`.
The limit then counts the joined rows.
Joining the rows of a page chosen before the join would make the SQL depend on the position of the call; [`from`](queries-as-sources.md) of the page tells it apart.
