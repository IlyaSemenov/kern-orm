# Types in the PostgreSQL schema of a `Db`

An unqualified type name in a cast resolves through `search_path` rather than the PostgreSQL schema of a `Db`, so `param` with such a type, such as an enum in the schema of each tenant, fails outside `search_path` ([tables, schemas, and Db](../contributing/architecture/schemas.md)).
A type can name a fixed schema, but cannot follow the PostgreSQL schema of a `Db`.
