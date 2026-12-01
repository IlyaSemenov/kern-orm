# Recurrent SQL of migrations

SQL that the migrator runs again after every migration, such as of functions and views, as rake-db runs recurrent migrations ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/migration-setup-and-overview.md#recurrent-migrations)).

The other migrators of the matrix have no option that runs SQL of your own after migrating:

- Drizzle ORM: the configuration of `migrate` has only the folder of migrations and the name and schema of their table ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/migrator.ts#L12-L18)).
- Kysely: its `Migrator` takes no such option ([source](https://github.com/kysely-org/kysely/blob/v0.29.8/src/migration/migrator.ts#L811-L884)).
- Prisma ORM: `prisma db seed` runs its seed, and neither `migrate dev` nor `migrate reset` runs it ([docs](https://github.com/prisma/docs/blob/7503f8376a127831ad15a4a46905b23a15369167/apps/docs/content/docs/orm/v7/prisma-migrate/workflows/seeding.mdx#L39-L45)).
- node-pg-migrate: none of its options does ([docs](https://github.com/salsita/node-pg-migrate/blob/v9.0.0/docs/src/cli.md#L83-L109)).
