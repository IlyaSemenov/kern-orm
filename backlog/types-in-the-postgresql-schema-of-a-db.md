# Types in the PostgreSQL schema of a `Db`

A cast to an enum named without a schema names the PostgreSQL schema of the `Db` ([decision](../contributing/decisions/schemas/postgresql-schema-of-an-enum.md)), but the name given to `defineType` in its options, such as of a composite type or a domain in the schema of each tenant, resolves through `search_path`.
It can name a fixed schema, but cannot follow that of a `Db`.

Values of such a column work without `search_path` in inserts and updates, and, for a type that is not composite, in filters and `after`.
Casts fail with `type "size" does not exist`: of the values that a query compares with a column of a type defined with `composite: true`, of `param`, also of an array, of plain values of `caseWhen` and `positionIn`, and of the values that `toSortKeyValues` returns, so also of pagination cursors.
`findSchemaMismatches` reports the column as one of a type that does not exist.

- Following the schema is a choice of the type, such as an option of `defineType`, since most of its types are those of extensions.
- The compiler, the check of the schema, and the comparison of types use `followsSchema` of `kern-db/builder`, so a type marked as an enum needs no other change there.
