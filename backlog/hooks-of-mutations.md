# Hooks of mutations

Code of a table that runs before or after each insert, update, or delete of its records, as the hooks of Orchid ORM ([before](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/hooks.md#before-hooks), [after](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/hooks.md#after-hooks)) and the query extensions of Prisma ORM ([docs](https://www.prisma.io/docs/orm/v7/prisma-client/client-extensions/query)) do.

- Decide what a hook gets of a mutation of many records, and of a SQL statement, which changes rows that a hook of the table cannot know.
