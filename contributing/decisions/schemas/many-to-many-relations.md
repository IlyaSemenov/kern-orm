# Many-to-many relations

A relation `many` goes through a join table by the option `through`, with the columns of the table that equal the keys of the two sides:

```ts
form: {
  editors: many(user, {
    from: "id",
    through: { table: formEditor, from: "formId", to: "userId" },
    to: "id",
  }),
},
```

A query of the relation joins the table to the target, so a record comes once for each row of the table that relates it.

## The join table in `FROM`

```sql
SELECT ... FROM "user" JOIN "form_editor" ON "form_editor"."user_id" = "user"."id" WHERE "form_editor"."form_id" = "form"."id"
```

- The query has a row for each pair of a row of the join table and a record that it relates, so `count`, the other aggregates, and a page agree with the rows.
- Each row has one value of a column of the join table, so [reading these columns](#columns-of-the-join-table) needs no aggregate.
- A record repeats without a unique key of both sides, such as the users who submitted a form through its submissions; `distinctOn` of its key gives it once, and so does `distinct` when the query selects the key and only values that are the same in every repetition, such as other columns of the record.
- A key of the target no longer tells one row, so `find` and `findBy` of such a relation take one row with a limit.

`EXISTS` of the join table in the filter of the target, as Orchid ORM builds, gives each record once and needs no join in the statement.
But it chooses no row of the join table, so a column of it would need an aggregate or a rule for several rows, and two columns could come from different rows.
Speed did not tell them apart in a measurement of 2000 users with 20000 persons and a unique key of both sides: PostgreSQL planned both the same way for one user, and the medians of a page and of the counts of all users were equal within noise.

## Columns of the join table

The callbacks of a query of the relation have the columns of the table under `$through`, a name that no column or relation can take:

```ts
form.editors
  .orderBy(user => user.$through.addedAt)
  .select("email", user => ({
    addedAt: user.$through.addedAt,
  }))
```

- Listing the columns in the declaration, as `extra` of Objection.js does, would let object conditions, column keys, and `after` name them.
  But the target would be another table in types, so helpers of the target table would not take the query, and a column could take the key of a column of the target.
- A second parameter of the callbacks would keep the references free of a member that is not a field, but `having` and `orderBy` already have the selected fields there.
- A relation to the join table with the related record nested in each row needs no new API, but clauses and helpers of the target table do not apply to it.

In types, the schema context of a query carries the references that its relation adds, `unknown` for any other query, and the callbacks intersect them with theirs.
It costs about 3 instantiations for each callback of any query and about 15 for each use of a relation, up to 7% of a query in `bench:types`.
A condition on the context in the references of the callbacks cost about 20 for each callback, and an intersection inside the condition that gives the relations, rather than around it, about 700 more for the first query of a program.

`$through` is an accessor of a class in types, so that TypeScript drops it from a spread of the references as the runtime does.
References returned without a copy, such as `select(user => user)`, are rejected by TypeScript for such a relation, unlike a spread of them, which selects the same fields.
Accepting them would need the constraint and the result of the selection of every `select` to leave `$through` out.

## An option of `many`

- A function of its own, such as `manyThrough(user, formEditor, keys)`, would separate two ways to declare one kind of relation, whose queries are the same.
- An overload of `many` would report a wrong key of any relation by the errors of the last overload; one signature with an optional `through` reports it at the key.
- `one` takes no `through`: a relation `one` followed by another one is reached by nesting, such as `field.form.get(form => form.owner.get("email"))`.

## Relations through other relations

The table of `through` need not be a join table: `through: { table: field, from: "formId", to: "id" }` relates a form to the answers of its fields.
So one mechanism covers a flat list of records across two relations.

- Naming two relations, such as `through: ["fields", "answers"]`, would not repeat their keys and could cover a longer path.
  But the types of a declaration would depend on other declarations of the same call of `$relations`, and a join table alone would need two relations declared for it.
- Chaining in a query, such as `form.fields.chain("answers")` of Orchid ORM, needs no declaration, but gives a query with the sources of every relation on the way, and a join table would still need a declaration.

Revisit it when an application needs a relation across more than one table between its sides.
