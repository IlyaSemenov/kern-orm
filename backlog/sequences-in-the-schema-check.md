# Sequences in the schema check

[`findSchemaMismatches`](../contributing/architecture/schemas.md#schema-check) checks the tables of a `Db` but not its [sequences](../contributing/architecture/schemas.md), so a sequence missing from the PostgreSQL schema of the `Db` fails only when a statement uses it.

- Check that each sequence of the schema exists as a sequence, by `relkind = 'S'` of `pg_class` in the PostgreSQL schema that the check reads.
- Report a missing sequence by its key in `key` of the mismatch, which no table of the schema has, and tell in the message that it is a sequence.
- Decide whether such a mismatch has `affectsReads`, since a query reads a sequence only when it calls `nextval`.
