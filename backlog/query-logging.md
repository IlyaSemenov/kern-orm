# Query logging

Logging the statements of queries with their parameters, as the `logger` of Drizzle ORM 1.0.0-rc.6 does ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/logger.ts)), and with their durations, as the `log` option of Kysely does ([docs](https://kysely.dev/docs/recipes/logging)); Prisma ORM ([docs](https://www.prisma.io/docs/orm/v7/prisma-client/observability-and-logging/logging)) and Orchid ORM ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/orm-setup.md#log)) log queries too.

- Decide whether it logs SQL text and the statements of transactions, such as `BEGIN` and `SAVEPOINT`, beside the queries of tables.
