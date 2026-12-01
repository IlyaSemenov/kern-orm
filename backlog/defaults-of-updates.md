# Defaults of updates

A value computed for each update of a table and set in a column that the update does not set, such as the time of the last change, as `@updatedAt` of Prisma ORM ([docs](https://www.prisma.io/docs/orm/v7/reference/prisma-schema-reference)) and `$onUpdate` of Drizzle ORM 1.0.0-rc.6 ([docs](https://orm.drizzle.team/docs/column-types)) do.
`setOnUpdate` of Orchid ORM ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/common-column-methods.md#setonupdate)) also replaces a value that the update sets, unless its function returns `undefined` for it ([tests](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/packages/pqb/src/columns/column.test.ts)).

- Decide whether an [update without values](../decisions/mutations/update-without-values.md) sets the column, and whether the update of `upsert` does.
