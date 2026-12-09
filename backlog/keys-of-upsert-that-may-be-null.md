# Keys of `upsert` that may be `NULL`

`find` and `findBy` take a query or an expression that may be `NULL`, such as `db.item.findBy({ code: db.form.find(id).get("note") })`, since a filter by `NULL` finds no row.
`upsert` after them inserts this value.
When it is `NULL`, `ON CONFLICT` finds no conflict, unless the unique index is `NULLS NOT DISTINCT`, so for a unique key of a nullable column each call with `NULL` inserts another record.
PostgreSQL rejects `NULL` of a primary key.

- Decide whether `upsert` rejects such a key in types or at runtime: only the values tell that they may be `NULL`, which the state of `find` does not keep, and a part of the state for them costs every `find` and `findBy`.
- Alternatively, the types of `find` and `findBy` reject such a value, which would also reject filters by a nullable column of a parent row.
