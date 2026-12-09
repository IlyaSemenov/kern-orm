# `assumeNotNull` of expressions and queries

A function `assumeNotNull` of an expression with a type or a query of one value, which tells TypeScript that its SQL value is never `NULL`, as `!` does for a value and as the method `assumeNotNull` of a `sql` fragment without a type does for the fragment; a value of a type of `transformWithNull` keeps what it decodes other values to.
It sets a column that is not nullable from a nullable one whose value the application knows to be there, such as `db.post.insert({ title: assumeNotNull(db.draft.find(id).get("title")) })`; without it, a `sql` fragment of the query does, whose value types do not check.

- Kysely has the method `$notNull()` of an expression ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/expression/expression-wrapper.ts#L254-L263)).
- Preliminary decision: a function rather than a method of a query, which would also apply to an executed query, whose value it does not change.
- Decide what it gives for a query: an expression, which does not carry the relations of the query into the state of a mutation, as that of `coalesce` does not.
