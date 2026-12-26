# Types in the PostgreSQL schema of a `Db`

An unqualified type name in a cast resolves through `search_path` rather than the PostgreSQL schema of a `Db`, so `param` with such a type, such as an enum in the schema of each tenant, fails outside `search_path` ([tables, schemas, and Db](../contributing/architecture/schemas.md)).
A type can name a fixed schema, but cannot follow the PostgreSQL schema of a `Db`.

Values of such a column work without `search_path` in inserts, updates, filters, and `after`.
Casts fail with `type "status" does not exist`: of `param`, also of an array, and of the values that `toSortKeyValues` returns, so also of pagination cursors.

- An unqualified type keeps its meaning, since `public` and the schema of a tenant may have different types of one name: following the schema of the `Db` is a choice of the type.
