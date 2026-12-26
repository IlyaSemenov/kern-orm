# Recreating a view with its privileges

A helper that drops a view and creates it again of another definition keeping its owner and the privileges on it, as `recreateFunction` keeps those of a function, for a change that `CREATE OR REPLACE VIEW` cannot make, such as of the columns of the view.
`dropView` followed by `createView`, and the rollback of `replaceView` with `rollback: "recreate"`, lose its grants.

A view has more kinds of privileges than a function, such as `SELECT`, `INSERT`, `UPDATE`, and `DELETE`, and privileges on its columns.

Open questions:

- How to restore the privileges on the columns of the view when the new definition renames or removes a column.
- Whether `replaceView` gets another mode of `rollback` that also keeps the grants on the view and on its columns.
  `"recreate"` is documented to lose them, and keeping them would change the access that an existing migration leaves.
