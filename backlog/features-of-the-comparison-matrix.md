# Features of the comparison matrix

Fill the matrices of [docs/orm/comparison.md](../docs/orm/comparison.md) and [docs/migrations/comparison.md](../docs/migrations/comparison.md) with the rows that the [rules of the comparison matrices](../contributing/conventions/documentation/user-documentation/comparison-matrices.md) choose.
Start with the matrix of migrations, whose domain is smaller.

## Steps

1. Go through every page of the site of the Kern library of the matrix and add a row of each capability that users meet, with the cell of the Kern library alone: everyday capabilities, such as rolling back migrations, beside those that set the Kern library apart.
2. Go through the main sections of the documentation of each project of the matrix and add rows of its capabilities that the Kern library lacks.
3. Group the rows consistently, and merge rows that judge the same capability.
4. Record how every project of the matrix handles each row, as [Writing a record](../contributing/conventions/documentation/comparison.md) requires, and fill its cells.
   Review a row for every project of the matrix together rather than for one of them, such as Orchid ORM, so that the columns rest on research of the same depth.
   For a feature that the documentation of a project states plainly, its documentation is evidence enough.

## Rows

The rows of both matrices are complete.
Every cell of the migrations matrix is reviewed.
Continue step 4 with the matrix of the ORM.

## Other work

- Record the requests of features that the maintainers of a project declined, such as of Orchid ORM, which the matrix shows as `declined`.
- Add a matrix of kern-db once contributing/comparison/ covers it, against Slonik and against a client of PostgreSQL used directly, and link it with the other matrices by their lines of links.
