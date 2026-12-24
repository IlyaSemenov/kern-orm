# Queries as sources

`from` takes a query and starts a new one over its rows, whose columns are the selected fields; `join` and `leftJoin` take the rows of a query in the same form:

```ts
const totalsQuery = db.submission.groupBy("formId").select("formId", () => ({
  submissions: count(),
}))

await from(totalsQuery)
  .where(total => total.submissions.gt(5))
  .select("formId")

await db.form
  .join({ total: from(totalsQuery) }, form => form.$joined.total.formId.eq(form.id))
  .select("name", form => ({
    submissions: form.$joined.total.submissions,
  }))
```

## One entry point

`from(table)` already starts a query from a declaration, so the same function starts one from a query, and a subquery appears in the code where `from` is written.

- A join that takes a query with clauses, as in `join({ form: db.form.where({ published: true }) }, on)`, would be shorter.
  But the call would not show that the source is a subquery, that its columns are only the selected fields, and that it has no relations or default scope, while `db.form` beside it is a table.
  Its type could not tell which columns the source has either: `const query: typeof db.form = db.form.select("id")` is valid and hides the selected fields, so the types would give every column of the table where the statement has only `id`.
  A query without `select` would also need all columns of its table there, unlike everywhere else, where it has no fields.
- A method of the query, such as `query.asSource()`, would be found by completion.
  But it would be a member of every query for a specialized transformation, and [such transformations are functions](methods-and-functions.md).

## Fields selected explicitly

A query has no fields until it selects them, so a query without `select` is rejected rather than read as one with all columns of its table.
The columns of the source are then the ones that the code names, and a query annotated as `typeof db.form`, whose type hides the fields that it selects, is an error rather than a source with columns that the statement lacks.

## Keys and relations

The rows of a query need not be records of its table: a group, a join, or a page of `distinct` has other keys, or none, so the source has neither keys nor relations.
Relations are members of the references of callbacks, which a selection spreads, and would hide fields of the same names, so a later version must add them by an option rather than by default.

## Separate API for `WITH`

A common table expression has a name, can be read several times, and can be computed once by `MATERIALIZED`, while a derived source of `from` is a part of one place of a statement.
One API of both would need an option that most calls do not use, or would leave to the compiler where a statement writes `WITH`, which can change the plan.
