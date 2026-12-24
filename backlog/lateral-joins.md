# Lateral joins

A source of a [join](../contributing/architecture/queries/joins.md) that reads the columns of the sources before it, as `LATERAL` lets it, such as the last three submissions of each form, or the nearest administrators of a record among those of its ancestors:

```ts
await db.form
  .leftJoin(
    form => ({
      latest: from(
        form.submissions.orderBy({ createdAt: "desc" }, { id: "desc" }).limit(3).select("id"),
      ),
    }),
    TRUE,
  )
  .select("id", form => ({
    submissionId: form.$joined.latest.id,
  }))
```

- A callback as the first argument of `join` and `leftJoin` receives the references of the query, also `$joined`, and returns the object of the source, a query of [`from(query)`](../contributing/architecture/queries/sources.md).
  It always writes `LATERAL`, so that the SQL does not depend on what the query reads.
- The compiler writes `LATERAL` for a source marked `lateral`, which lowering does not mark yet.
- Kysely and Drizzle ORM have methods of their own for `LATERAL`; Orchid ORM has them too, and also writes `LATERAL` for `join` whose callback returns a query that a plain join cannot express ([comparison](../contributing/comparison/queries.md#joins-of-tables)).
