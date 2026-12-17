# Record width for decoding

The [row decoder](../../../packages/orm/src/result/result.ts) checks each row against all its result fields, including any extra sort columns.
Only the leading fields belong to the record.
The driver and nested result decoders each compute that width once and pass it to the row decoder.

Computing the width inside the row decoder would save a parameter, but would check the result conversion for extra columns on every record.
Storing the width in the result plan would duplicate information on every compiled query, including those that only return a single value.

The [decoding benchmark](../../../benchmarks/runtime/decoding.bench.ts) reads 1000 records from a driver with prepared rows.
For a single text column, `map` returns the text of each record.
The first three scenarios gave these median changes in execution time relative to computing the width per record, over 18 pairs of processes per runtime.

| Selection                  |            Bun 1.4.5 |      Node.js 24.18.1 |
| -------------------------- | -------------------: | -------------------: |
| One text column            | +0.2% (inconclusive) |                −4.6% |
| One text column with `map` |                −1.9% |                −4.3% |
| Ten columns of mixed types |                +1.6% | −0.4% (inconclusive) |

Computing the width once favors narrow records at a small cost for wide records on Bun.
Passing only the number of extra columns and subtracting it inside the row loop also cost time for wide records on Bun (+2.4% over 12 pairs).
