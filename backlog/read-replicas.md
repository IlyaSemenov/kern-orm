# Read replicas

Reads sent to replicas of the database, and writes and transactions to the primary, as the read replicas extension of Prisma ORM does ([docs](https://www.prisma.io/docs/orm/v7/prisma-client/setup-and-configuration/read-replicas)); `withReplicas` of Drizzle ORM sends queries to the primary by default, and a query of `db.$replica` to a replica ([source](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/async/db.ts#L418-L443)).

- Decide how code reads from the primary a record that it has just written outside a transaction.
