# Long names in declarations

PostgreSQL truncates a table or column name of more than 63 bytes, with a notice on every statement, so two names that share their first 63 bytes name one table or column ([tables, schemas, and Db](../contributing/architecture/schemas.md)).

- Decide whether `declareTable` rejects such a name, whose length in bytes depends on the server encoding.
