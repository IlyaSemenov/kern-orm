# Table variants

A query is tied to a table by object identity, so it cannot run against a table variant such as one with a different physical name ([tables, schemas, and Db](../contributing/architecture/schemas.md)).
This covers tables shared between schemas that differ only in PostgreSQL schema and relations; variants would need a separate table binding concept.
