# No queries or expressions for nullable keys of `upsert`

`upsert` rejects, when it is called, a query or an expression for a nullable column of the key of `find` or `findBy`, apart from a value of `param`:

```ts
// `code` is a nullable unique column
await db.item.findBy({ code }).upsert({ name })

// Rejected
await db.item.findBy({ code: db.form.find(id).get("note") }).upsert({ name })
await db.item.findBy({ code: sql`lower(${code})` }).upsert({ name })

// Instead, where the value is never `NULL`
await db.item
  .insert({ code: sql`lower(${code})`, name })
  .onConflict("code")
  .merge()
```

`ON CONFLICT` finds no conflict of `NULL`, unless the unique index is `NULLS NOT DISTINCT`, so each upsert by a key that is `NULL` inserts another record, without an error.
It gives up expressions that are never `NULL`, such as `lower` of a value, and upserts by `NULL` of an index of `NULLS NOT DISTINCT`, which the declaration of a table does not tell.

For the same reason, `upsert` by a [key of the records that are not deleted](../schemas/predicates-of-unique-keys.md) takes only `NULL` for the column of `softDelete`:

```ts
// Rejected
await db.user.findBy({ email }).upsert({ deletedAt: new Date() })
```

The index of the key leaves the deleted record out, so each upsert would insert another one, also beside a record that is not deleted, which would stay unchanged.

The alternatives for a nullable column of the key:

- Any query and expression, as `find` and `findBy` take them, where `NULL` finds no row.
  A missing row of a query then silently duplicates records.
- Types that reject them where their value may be `NULL`, before the code runs.
  The state of a query of `find` would keep whether the values of its key may be `NULL`, which costs each `find` and `findBy`, also without `upsert`.
  Types of `find` and `findBy` that reject such values cost less, but also reject reading by a nullable column of another record.
- A statement that inserts the record only when its key is not `NULL`, as `INSERT ... SELECT ... WHERE`.
  It takes every expression, but `upsert` could then change no row, rather than one.
