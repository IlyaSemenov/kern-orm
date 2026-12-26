# Hooks of mutations

Code of a table that runs before or after each insert, update, or delete of its records, as the hooks of Orchid ORM ([before](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/hooks.md#before-hooks), [after](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/hooks.md#after-hooks)) and the query extensions of Prisma ORM ([docs](https://www.prisma.io/docs/orm/v7/prisma-client/client-extensions/query)) do.

## Hooks after the commit

Hooks after the commit serve to clear caches, so that no code that writes to a table has to remember it ([#5](https://github.com/IlyaSemenov/kern-orm/issues/5)).
An application of Orchid ORM that uses them needs:

- one call for each statement, with all rows that it changed and only the columns that the hook asks for;
- whether the statement inserted, updated, or deleted them;
- the values before an update, such as when a record moves from one parent to another;
- nothing for SQL statements and for the rows that a cascade changes.

They build on [`afterCommit`](../contributing/architecture/transactions.md#callbacks-after-the-commit): a mutation calls them after its statement outside a transaction, and after the commit inside one.
Inside a transaction, the mutation must add its callback before it sends its statement, and the callback does nothing when the statement fails.
After the statement, adding the callback can throw while the change stays: beside a nested transaction that started meanwhile, and in an external transaction whose connection has no `afterCommit`.

## Open questions

- Decide what a hook gets of a mutation of many records, and of a SQL statement, which changes rows that a hook of the table cannot know.
