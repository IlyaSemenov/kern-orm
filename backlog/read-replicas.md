# Read replicas

Reads sent to replicas of the database, and writes and transactions to the primary, as `withReplicas` of Drizzle ORM 1.0.0-rc.6 ([docs](https://orm.drizzle.team/docs/read-replicas)) and the read replicas extension of Prisma ORM ([docs](https://www.prisma.io/docs/orm/v7/prisma-client/setup-and-configuration/read-replicas)) do.

- Decide how code reads from the primary a record that it has just written outside a transaction.
