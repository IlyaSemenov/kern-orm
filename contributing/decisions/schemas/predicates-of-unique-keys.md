# Predicates of unique keys

PostgreSQL infers a partial unique index as the arbiter of `ON CONFLICT` only from a condition that implies its predicate, so a key states the predicate of its index in the declaration of the table, and `onConflict` takes only the columns of the key:

```ts
const submission = declareTable("submission", columns, {
  unique: [{ columns: ["formId", "userId", "date"], where: { userId: notNull } }],
})

await db.submission.insertMany(submissions).onConflict("formId", "userId", "date").merge("complete")
// ON CONFLICT (form_id, user_id, date) WHERE user_id IS NOT NULL
```

A declaration states what the database has, so the schema check also requires the predicate to match.

## Predicate derived from nullable columns

A condition `IS NOT NULL` of every nullable column of a key infers an index with or without such a predicate, so kern-orm could write it for every key, without an option.
It would save the declaration and keep a query working while one index replaces the other, but:

- The declaration would not tell that the index is partial, and nothing would show where the condition of the statement comes from.
- It would change statements of tables that have both indexes of the same columns.
  With `(a, b)` and `(a, b) NULLS NOT DISTINCT WHERE a IS NOT NULL`, a second row `(1, NULL)` is a unique violation of the second index, and with the condition it is a conflict, which `merge` updates.

## Predicate in the query

`onConflict` could take the condition beside the columns, as SQL or as an object.
Each query would repeat what the database has once, and `upsert` of a query of `findBy` would need it too.

## Only `notNull` of columns of the key

Such a key holds for every record, so `findBy`, relations `one`, and `upsert` take it without a check of their own.
Another predicate, such as of a constant or of a column outside the key, makes a key that holds only among some records, which these must not rely on.
The object of `columns` and `where` can take such predicates later.

`where` is an object rather than a callback, so that code tells which columns it tests, as the [conditions of relations](conditions-of-relations.md) do.
