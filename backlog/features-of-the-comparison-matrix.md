# Features of the comparison matrix

Fill the matrices of [docs/orm/comparison.md](../docs/orm/comparison.md) and [docs/migrations/comparison.md](../docs/migrations/comparison.md) with the rows that the [rules of the site](../development/user-documentation.md#site) choose.
Start with the matrix of migrations, whose domain is smaller.

## Steps

1. Go through every page of the site of the Kern library of the matrix and add a row of each capability that users meet, with the cell of the Kern library alone: everyday capabilities, such as rolling back migrations, beside those that set the Kern library apart.
2. Go through the main sections of the documentation of each project of the matrix and add rows of its capabilities that the Kern library lacks.
3. Group the rows consistently, and merge rows that judge the same capability.
4. Record how every project of the matrix handles each row, as [Writing a record](../comparison/README.md#writing-a-record) requires, and fill its cells.
   Review a row for every project of the matrix together rather than for one of them, such as Orchid ORM, so that the columns rest on research of the same depth.
   For a feature that the documentation of a project states plainly, its documentation is evidence enough.

## Rows

The rows of both matrices are complete; continue with step 4.

Before step 4, move the column of Drizzle ORM in both matrices and in [comparison/](../comparison/README.md#projects) to 1.0.0-rc.6, or to 1.0.0 once it is released, checking again each record that cites 0.45.4.

Review first, for every migrator, the rows where kern-migrations may differ from rake-db: `schemas-at-once`, `separate-histories`, `package-migrations`, `outside-transaction-inside-one`, `custom-helpers`, and `verifying-rollbacks`.

Check in the listed versions the past issues of rake-db, Drizzle ORM, and Kysely that [comparison/migrations.md](../comparison/migrations.md) records, such as of locks and of migrating inside a transaction, for the cells of their rows.

## Other work

- Record the requests of features that the maintainers of a project declined, such as of Orchid ORM, which the matrix shows as `declined`.
- Add a matrix of kern-db once comparison/ covers it, against Slonik and against a client of PostgreSQL used directly, and link it with the other matrices by their lines of links.
