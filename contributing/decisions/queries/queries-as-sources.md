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
  A query without selected fields would also need all columns of its table there, unlike everywhere else.
- A method of the query, such as `query.asSource()`, would be found by completion.
  But it would be a member of every query for a specialized transformation, and [such transformations are functions](methods-and-functions.md).

## Fields selected explicitly

A query without selected fields is rejected rather than read as one with all columns of its table.
The columns of the source are then the ones that the code names, and a query annotated as `typeof db.form`, whose type hides the fields that it selects, is an error rather than a source with columns that the statement lacks.

## Columns that types do not see

When a condition chooses between two queries, TypeScript reduces the type of the choice to the query with fewer fields, so the source can have a column that its type lacks:

```ts
const source = from(withScore ? db.submission.select("id", "score") : db.submission.select("id"))
```

A query over the source rejects the key of a column in whose place it has selected another field ([names of sort keys](names-of-sort-keys.md)), but `select("*")` and a spread of the columns still select such a column, also in place of another field.
TypeScript types a spread of any object with a property that its type lacks the same way.

- Rejecting `select("*")` and a spread, as [over `unionAll`](unions-of-queries.md#columns-selected-by-name), would take away the usual way to select the fields: a query over `from` starts without them.
- Types invariant in the selected fields would reject such a choice, but also a helper that takes a query with more fields than it needs.
- A property of the types of the fields that only keeps TypeScript from reducing the choice leaves such helpers valid.
  But whether the choice then has a method that changes the state, such as `take`, depends on which of the queries the code creates first and on the version of TypeScript.

## Keys and relations

The rows of a query need not be records of its table: a group, a join, or a page of `distinct` has other keys, or none, so the source has neither keys nor relations.
Relations are members of the references of callbacks, which a selection spreads, and would hide fields of the same names, so a later version must add them by an option rather than by default.

## Separate API for `WITH`

A common table expression has a name, can be read several times, and can be computed once by `MATERIALIZED`, while a derived source of `from` is a part of one place of a statement.
One API of both would need an option that most calls do not use, or would leave to the compiler the choice between a subquery and `WITH`, which can change the plan.
So the code chooses `WITH` by [`cte`](common-table-expressions.md), whose rows `from` reads in the same form, and which a join takes [without `from`](common-table-expressions.md#no-query).
