// The columns of packed nested rows cast to text by their types, as packing does, against two alternatives, for rows of 3, 10, and 30 fields, of which up to a sixth are Booleans: `::text` of the columns whose cast gives the output of their type and `format` with a test of `NULL` of the Booleans, and `format` of every column.
// It measures the time in PostgreSQL and of a round trip for all parents, the size of the SQL, and the time of a round trip for one parent, whose SQL PostgreSQL parses and plans each time.

import { measureExecution, measureRoundTrip, runBenchmark } from "../harness"
import {
  createNestedTables,
  packColumn,
  packRow,
  packValue,
  selectNested,
  selectParents,
} from "../nested-rows"
import { findMedian } from "../statistics"

// Both numbers are multiples of 6, so that each order of the three variants runs equally often.
/** Number of measurements for all parents of each variant. */
const rounds = 6

/** Number of round trips for one parent of each variant. */
const runs = 600

await runBenchmark(async run => {
  for (const table of await createNestedTables(run)) {
    const { fields } = table
    const nested = selectNested(table, ["c.position", ...fields.map(field => `c.${field.name}`)])
    const variants = [
      { name: "casts of types", row: packRow(fields) },
      {
        name: "::text or format",
        row: packRow(fields, field =>
          field.kind.sql === "boolean" ? packValue(`s.${field.name}`) : packColumn(field),
        ),
      },
      { name: "format", row: packRow(fields, field => packValue(`s.${field.name}`)) },
    ].map(({ name, row }) => ({
      name,
      query: selectParents(nested, row, "s.position"),
      executions: [] as number[],
      roundTrips: [] as number[],
      times: [] as number[],
    }))
    // The variants take turns in each of their six orders, so that the load of the server and the cache affect them equally.
    const takeTurns = (index: number) => {
      const first = index % variants.length
      const order = [...variants.slice(first), ...variants.slice(0, first)]
      return index % 2 === 0 ? order : order.toReversed()
    }
    for (let index = 0; index < rounds; index++) {
      for (const { query, executions, roundTrips } of takeTurns(index)) {
        executions.push(await measureExecution(run, query))
        roundTrips.push((await measureRoundTrip(run, query)).time)
      }
    }
    for (let index = 0; index < runs; index++) {
      for (const { query, times } of takeTurns(index)) {
        const start = performance.now()
        await run(`${query} WHERE p.id = 1`)
        times.push(performance.now() - start)
      }
    }
    for (const { name, query, executions, roundTrips, times } of variants) {
      console.log(
        `${String(fields.length).padStart(2)} fields, ${name.padEnd(16)}: PostgreSQL ${findMedian(executions).toFixed(1)} ms, round trip ${findMedian(roundTrips).toFixed(1)} ms, SQL of ${query.length} characters, round trip for one parent ${findMedian(times).toFixed(3)} ms`,
      )
    }
  }
})
