# Effect of mismatches on reads in the schema check

An application that only reads the tables of a Django application meets mismatches that break none of its queries: lengths of columns that it declares as `varchar`, `NOT NULL` columns that it does not declare, and deferrable foreign keys.
Each mismatch of `findSchemaMismatches` tells by `affectsReads` whether it can affect a query that reads the table, and a test filters by it:

```ts
const mismatches = await findSchemaMismatches(db)
assert.deepEqual(
  mismatches.filter(mismatch => mismatch.affectsReads),
  [],
)
```

A mismatch of type parameters affects reads by this rule when the declared type has parameters, since some, such as the dimensions of a vector, affect queries, and telling them apart would need a rule for each type.

The alternatives:

- A `kind` of each mismatch, such as `"nullability"`, lets a test accept any set of rules, also for an application that updates records but does not insert them, which `affectsReads` does not tell apart.
  But one rule has harmless and harmful cases: a column may be `NOT NULL` in the database alone or in the declaration alone, and a foreign key may be deferrable or not valid.
  So the kinds would have to split every rule by its cases, each test would have to know which of them affect reads, and a new case of a rule would change the kinds that tests list.
- An option of `findSchemaMismatches`, such as `{ access: "read" }`, is shorter for a `Db` whose tables are all only read.
  But a `Db` of tables that the application writes and tables that it only reads would need a list of tables in the option, which a filter by `key` gives without one.
- Declared type parameters compared only when the declaration has them, such as no mismatch of `varchar` and `varchar(100)`, needs no filter.
  But a test of migrations would then miss that PostgreSQL rounds or rejects the values that the declaration accepts, such as those of `numeric(10,2)` declared as `numeric`.
