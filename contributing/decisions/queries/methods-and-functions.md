# Query methods and standalone functions

Query methods provide the common operations of building a query.
For example, `orderBy` adds sort keys, and `after` and `before` filter rows by the values of those keys.

For a specialized transformation of an existing query, prefer a standalone function that also works with `use`.
Reversing the order needs the expressions and directions of the sort keys, so `kern-orm` provides the function without exposing those internals.
An application operation that uses only the public API, such as moving a record within a list, can live in an [extension package](../packages/extension-packages.md).

```ts
import { reverseOrderBy } from "kern-orm"

const formsQuery = db.form.orderBy("name", "id")

const prev = await reverseOrderBy(formsQuery).after(form).take().optional()
const last = await formsQuery.use(reverseOrderBy).take().optional()
```

## A method for every transformation

A method such as `formsQuery.reverseOrderBy()` appears beside `orderBy` in completion, needs no import, and keeps a chain shorter.
Each such method also appears on every select query, including queries without sort keys.

Both esbuild and Rolldown keep the methods of the query class when an application uses it.
The [package test](../../../packages/orm/tests/package/consumer.package-test.ts) checks that Rolldown drops `reverseOrderBy` when a consumer sorts with `orderBy` alone and keeps it when the consumer calls it through `use`.

Adding the method also costs TypeScript instantiations in the [query benchmarks](../../../benchmarks/types/queries.bench.ts) of helpers that never reverse the order.
The other 113 benchmarks in this comparison had the same counts with either API.

| Helper                   | Method | Function |
| ------------------------ | -----: | -------: |
| `map`                    |   1031 |     1025 |
| `map` keeping the fields |   1765 |     1762 |
| `map` nesting the record |   1138 |     1135 |
| Selection                |   1195 |     1192 |
| Relations                |   1323 |     1320 |

## Sharing `derive` with a standalone function

The methods of `SelectQuery` and `reverseOrderBy` call the same internal function `derive(query, changes)`.
Keeping `derive` as a private method would leave it inaccessible to the standalone function.

The [building benchmark](../../../benchmarks/runtime/building.bench.ts) measures 1,000 chains of five clauses without reversing the order, compiling SQL, or running a statement.
The two builds differ only in the definition and calls of `derive`.
Each pair of processes measures `derive(query, changes)` against `this.derive(changes)`, alternating which runs first.

On Linux x64, both builds ran in one container pinned to one logical CPU with a quota of one CPU.
Across 64 pairs per runtime, both 96.7% confidence intervals for the median change in time included zero.

- Node.js 24.18.1 measured +2.1% (−0.2% to +3.8%).
- Bun 1.4.5 measured +0.3% (−2.1% to +1.3%).

On macOS arm64, Node.js 24.18.1 measured +2.6% across 24 pairs (97.7% confidence interval of +1.6% to +2.8%).
