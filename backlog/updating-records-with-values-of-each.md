# Updating records with values of each

An update of several records, each with its own values, such as the positions and titles of the fields of a form from a request, in one statement, `UPDATE ... FROM (VALUES ...)` matched by a key, with the values encoded by the types of their columns rather than SQL types written by hand, as `updateMany` and `updateManyBy` of Orchid ORM 1.78.47 ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/update.md#updatemany)).

- The parameters of `VALUES` have no column to type them, so the statement casts them to the cast types of their columns, as `param` with a type does.
- Arrays of the values of each column, `unnest($1::uuid[], $2::text[])`, would keep the text of the statement the same for any number of records and their parameters within the limit, as [bulk inserts beyond the parameter limit](bulk-inserts-beyond-the-parameter-limit.md) weighs for inserts.
- A value may also be a condition rather than a value to set, such as the parent that the caller expects the record to have, so that an ID of another parent changes nothing: `(id, form_id) = (v.id, v.form_id)`.
  Decide how the call tells such columns from those to set, and how the caller learns which records did not match.
- PostgreSQL updates a record once from any of several matching rows, so records with one key twice must reject.
- `RETURNING` gives the rows in any order, so a caller must match them by the key rather than by position.
- Decide whether a record without a row rejects, as a query of `find` does, and whether records may set different columns.
