# Backfill of added columns

An option of an added column that fills the rows that the table has from other columns, such as `first_name || ' ' || last_name`, which `initialDefault` cannot read.
It would add the column without `NOT NULL`, run an `UPDATE` of the expression, and then set `NOT NULL`, which needs `notNull` apart from the definition, so that the helper does not parse it.

Three steps do it: an `addColumn` without `NOT NULL`, a step of SQL, and a `changeColumn` that sets `NOT NULL`.
The option would save writing them, at the cost of a new version of every row, the triggers of `UPDATE`, and a scan of `SET NOT NULL` under the lock of `ALTER TABLE`.
Add it when migrations of an application often fill a new column from other columns.
