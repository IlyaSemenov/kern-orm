# Comparison matrices

Keep `docs/orm/comparison.md` and `docs/migrations/comparison.md` matrices of features for choosing a library, whose rows `docs/.vitepress/comparison/orm.ts` and `docs/.vitepress/comparison/migrations.ts` define, with the review date, and link each page from the other by a line of links under its title.

- Take the status of a cell of another project from a record of [contributing/comparison/](../../../comparison.md), from its documentation where it states the feature plainly, or, for a feature that the Kern library of the page lacks, from the item of [backlog/](../../../../backlog.md) that keeps the capability of the project, and link the source, with its version when it differs from the version of its column.
  Link the record of contributing/comparison/ from its row, if there is one.
- Judge every project, the Kern library included, on equal terms by the task of users that the row names, not by the verdict of the record, which compares the project with Kern: choose the status of a cell by what the project can do for the task, so that a project that `differs` may support it, and state in its note what the project does for the task.
- Give `limited` to a feature that users compose by hand when the project does a part of it with something made for it, such as a builder of the change whose rollback users write in `down`, an option that stops a run before a given migration, or a mode that runs statements outside a transaction.
  Give `unsupported` when users do the whole feature with SQL, code, or tools of their own, such as a test against a database of their own, which every project allows.
  Apply the same criterion to every cell of a row, and before publishing a change of cells, compare the cells of each changed row across the projects.
- Count each project's official packages as part of the project, even when installed separately, such as `@kern-orm/reorder` for Kern and rake-db for Orchid ORM (see [Projects](../../../comparison.md#projects)).
  Use `external` only when a feature requires a third-party library.
  Name the separately installed package or third-party library in the note.
- Give a project `unsupported` for a defect only when its listed version has the defect, and `declined` only when the cell links the decision of its maintainers, such as a closed issue.
- Leave out the cell of another project until such a source checks it, which makes it `unknown`, and give `unknown` to a cell whose sources do not settle it.
- Keep the rows an inventory of what users can build and operate with the Kern library: the features that its site documents, and the features of other projects that it lacks, rather than the items of backlog/ alone.
  Give a feature of the inventory a row before its review, also with every other cell `unknown`.
- Name a row by the capability that its cells judge, and define it in its description so that its status has one meaning, such as Upserts in one statement rather than Upserts.
  In a group whose title names the capability that its rows share, such as Migration helpers, name a row by what sets it apart, such as Triggers.
  When the Kern library lacks only a convenience for what it does another way, name the convenience rather than the broader capability, such as Reversible helpers that change enum values rather than Changes of enum types, or tell the other way in the note of its cell, such as a fragment of `sql(type)` for a missing operator.
- From the cell of the Kern library of a feature that it lacks, link the item of backlog/ that would add it, or explain a feature that it leaves out by design, such as databases other than PostgreSQL, linking what to do instead when the site documents it.
- Keep claims of performance out of the matrices until benchmarks that the site publishes measure them.
