# Older versions of PostgreSQL

kern-orm supports PostgreSQL 17 and 18 when the application states the version in [`postgresVersion` of `createDatabase`](../contributing/architecture/mutations.md#existing-rows-before-postgresql-19), with [limits](../docs/orm/postgresql-versions.md#queries-that-require-postgresql-19) on `upsert` without values and `doSelect`.

What remains:

- A nested query that holds a copy of an expression that is a key of `groupBy` ([aggregates](../contributing/architecture/queries/aggregates.md)) fails before PostgreSQL 19 with `subquery uses ungrouped column "form.id" from outer query`, which does not name the required version.
  - An equivalent could group in a derived source, over which the nested queries read the keys.
  - The compiler would have to know the version, which only the execution of a `Db` reads now: as an option of `toSQL`, `query.toSQL({ postgresVersion: 18 })`, and by resolving the database before compiling, although the [function that returns the database](../docs/orm/schemas.md) may be unavailable where a query only compiles.
