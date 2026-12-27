# Benchmarks against other libraries

A comparison of the speed of kern-orm with other ORMs and query builders, published on the site beside the [matrix of features](../docs/orm/comparison.md), which has [no claims of performance](../contributing/conventions/documentation/user-documentation/comparison-matrices.md) until then.
The goal is for kern-orm to be the fastest of them, so the benchmarks also choose what to make faster, starting with [native results of drivers](native-results-of-drivers.md) and [prepared statements](execution-of-queries.md#prepared-statements).

- Compare Orchid ORM, Drizzle ORM, Kysely, and Prisma ORM, with the client used directly as the baseline.
- Compare the libraries in groups by client and runtime, such as postgres.js on Node.js or Bun SQL on Bun, each with the libraries that support it, and name those that do not.
  Run a group on the same database and data, and check that all its libraries return the same records.
- Cover a record by its key, a list of 100 records, a result of 10,000 rows, relations of one and of many records, an insert, an update, and a transaction.
- Measure the overhead of the library apart from the time of PostgreSQL: the SQL of relations differs between libraries, while the building of a query and the decoding of its rows are JavaScript.
  Measure also the throughput of concurrent queries, and the CPU time and the memory of the client.
- Use the settings that each library recommends, such as prepared statements, and publish the scripts, the versions, and the conditions with the results.
- Extend the [existing benchmarks](../contributing/development/benchmarks.md), which compare alternatives of kern-orm.
