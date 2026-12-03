# Defaults of updates only beside other assignments

A default of updates of a column, of `defaultOnUpdate`, is set by an update that sets other columns but not this one, also in the update of a conflict, and never by an update without values, which stays a select of its rows.

```ts
const form = declareTable("form", {
  id: t.uuid.primaryKey().hasDefault(),
  name: t.text,
  updatedAt: t.timestamptz.hasDefault().defaultOnUpdate(sql`now()`),
})

await db.form.find(formId).update({ name }) // sets "updatedAt" = now()
await db.form.find(formId).update({ name: undefined }) // SELECT, no write
await db.form.find(formId).update({ updatedAt: sql<string>`now()` }) // touches the record
```

It gives up:

- Touching a record by an update without values, as Orchid ORM does for its `updatedAt` of `timestamps()`, which adds `updatedAt = now()` also to an empty update ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/common-column-methods.md#timestamps)).
  A request that changes nothing, such as an empty PATCH, then writes no row, takes no row lock, and fires no trigger, as [an update without values](update-without-values.md) does; touching a record requires the column in the values.
- Replacing a value that the update sets, as `setOnUpdate` of Orchid ORM does unless its function returns `undefined` ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/common-column-methods.md#setonupdate)).
  An explicit value wins, also `EXCLUDED` of `merge`, so a migration of data or an import keeps the timestamps that it gives.
- Calling a function only for a row that the update changes: lowering calls it once for each statement, also when no row matches or no row of an insert conflicts, and for each call of `toSQL`, as it calls a function of a default of an insert ([decision](runtime-defaults-when-the-insert-runs.md)).
  A value for each row requires an expression of SQL, such as `clock_timestamp()`.

It sets the default also in `DO UPDATE SET` of `merge`, `update` of `onConflict`, and `upsert`, which update a record as `update` does, apart from the columns of the key of the conflict, which only an explicit assignment changes, whereas `onConflict(key).set()` and `onConflict(key).merge()` of Orchid ORM build their own assignments and omit its automatic timestamp ([source](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/query/basic-features/mutate/insert.sql.ts#L367-L410)).
