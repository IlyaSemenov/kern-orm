# Comparison with other projects

How other ORMs, query builders, and migrators handle the scenarios of kern-orm, by topic, as checked in their documentation, issues, sources, or a named version.
Each scenario states what kern-orm does, and gives each project a verdict:

- `fails`: it gets wrong what kern-orm covers.
- `lacks`: it lacks what kern-orm has.
- `has`: it has what kern-orm lacks.
- `differs`: it does the task another way.
- `same`: it does what kern-orm does.

The verdicts compare a project with kern-orm, while the matrices of the site compare every project, kern-orm included, on equal terms by the tasks of users.
A record that a row of a matrix links states what each project does for the task of the row, also where kern-orm lacks the task, rather than only how the project differs from kern-orm.

## Projects

Records of other projects, here and in [decisions](decisions.md), and the cells of the matrices of the site describe these versions unless they name another one, and a record of an issue or a pull request tells what the project did then.
When changing the version of a project, recheck against it the records and cells of the project that name no other version, and update the links to their sources.

- [Orchid ORM](https://github.com/romeerez/orchid-orm) 1.78.47, with its query builder pqb 0.73.36 and its migrator rake-db 2.37.48.
- [Drizzle ORM](https://github.com/drizzle-team/drizzle-orm) 1.0.0-rc.6, with its migrator Drizzle Kit 1.0.0-rc.6.
- [Kysely](https://github.com/kysely-org/kysely) 0.29.8.
- [Prisma ORM](https://github.com/prisma/prisma) 7.10.1.
- [rake-db-testing](https://github.com/IlyaSemenov/rake-db-testing) 0.3.0.
- [jest-prisma](https://github.com/Quramy/jest-prisma) 1.8.2, tests of Prisma ORM in transactions.
- [kysely-codegen](https://github.com/RobinBlomberg/kysely-codegen) 0.20.0, TypeScript types for Kysely generated from the database.
- [kysely-ctl](https://github.com/kysely-org/kysely-ctl) 0.22.0, a separate command line of Kysely for migrations and seeds.
- [Slonik](https://github.com/gajus/slonik) 49.13.0.
- [Bun SQL](https://bun.com/docs/runtime/sql) 1.4.4.
- [Postgres.js](https://github.com/porsager/postgres) 4.1.0.
- [node-postgres](https://github.com/brianc/node-postgres) 8.23.1.
- [Django](https://github.com/django/django) 6.0.10.
- [South](https://github.com/andrewgodwin/south) 1.0.2, the migrator of Django before 1.7.
- [node-pg-migrate](https://github.com/salsita/node-pg-migrate) 9.0.0.
- [Rails](https://github.com/rails/rails) 8.1.4.1, with its migrations of Active Record.
- [Hibernate ORM](https://github.com/hibernate/hibernate-orm) 7.4.
- [Doctrine ORM](https://github.com/doctrine/orm) 3.5.0.
- [Alembic](https://github.com/sqlalchemy/alembic) 1.20.1.
- [pgvector-node](https://github.com/pgvector/pgvector-node) 0.3.1, the types and distances of pgvector for clients and query builders of Node.js.
- [TypeORM](https://github.com/typeorm/typeorm) 1.1.3.
- [knex](https://github.com/knex/knex) 3.3.0.
- [MikroORM](https://github.com/mikro-orm/mikro-orm) 7.2.11.
- [SQLAlchemy](https://github.com/sqlalchemy/sqlalchemy) 2.1.9.
- [Objection.js](https://github.com/Vincit/objection.js) 3.1.5.
- [objection-reorder](https://github.com/IlyaSemenov/objection-reorder) 2.0.0, the order of records of a query of Objection.js.
- [orchid-pagination](https://github.com/IlyaSemenov/orchid-pagination) 2.4.3, pages by number and by cursor of queries of Orchid ORM.

## Topics

- [Queries](comparison/queries.md)
- [Filters and expressions](comparison/expressions.md)
- [Aggregates and groups](comparison/aggregates.md)
- [Converting results](comparison/results.md)
- [Nested rows](comparison/nested-rows.md)
- [SQL generation](comparison/sql.md)
- [Mutations](comparison/mutations.md)
- [Queries of SQL text](comparison/sql-queries.md)
- [Tables and schemas](comparison/schemas.md)
- [Transactions](comparison/transactions.md)
- [Errors](comparison/errors.md)
- [Notifications](comparison/notifications.md)
- [Testing](comparison/testing.md)
- Migrations:
  - [Running migrations](comparison/migrations/running.md)
  - [Histories and targets](comparison/migrations/histories.md)
  - [Transactions and locks of migrations](comparison/migrations/transactions.md)
  - [Steps of migrations](comparison/migrations/steps.md)
  - [Helpers of database objects](comparison/migrations/helpers.md)
  - [Verification and tests of migrations](comparison/migrations/verification.md)
  - [Scope of the migrator](comparison/migrations/scope.md)
