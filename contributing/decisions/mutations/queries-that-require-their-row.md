# Queries that require their row as values

A column that is not nullable takes a query of one value that requires its row, in rows `one`, whose value is never `NULL`, although the query is `NULL` without its row.

```ts
await db.field.insert({ formId: db.form.where({ name }).get("id"), label })

// Rejected by types
await db.field.insert({ formId: db.form.where({ name }).get("id").optional(), label })
await db.field.insert({ formId: db.draft.find(draftId).get("formId"), label }) // a nullable column
```

- The rows mode of a query tells whether it requires its row wherever it is executed, as `get` does by default, and `optional` and `required` change it, so the value of a column needs no mark of its own.
- PostgreSQL rejects `NULL` for such a column, so a value that the query lacks is never written.
- Without the row of the query, writing its value fails with a PostgreSQL error rather than with `NotFoundError`, and the call site gives no indication that the row may be missing.

The alternatives:

- A mark that the query has its row, as the `!` operator of TypeScript marks a value, with types that reject a query without the mark, as they reject an expression that may be `NULL`:

  ```ts
  await db.field.insert({ formId: db.form.where({ name }).get("id").assumeFound(), label })
  ```

  One rule types a query in every expression, and the mark shows that the row may be missing.
  But it repeats what `get` means, on every such value, and changes the value of the query wherever an expression takes it, such as in `where`, where nothing checks it.
  It means nothing for an executed query and a nested query of a selection, which reject without their row.
  Kysely has such a mark for an expression, `$notNull()` ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/expression/expression-wrapper.ts#L254-L263)).

- Any query whose value other than `NULL` is a value of the column, so that only PostgreSQL rejects `NULL`.
  Types then accept a query of a nullable column, and one of `optional`.
