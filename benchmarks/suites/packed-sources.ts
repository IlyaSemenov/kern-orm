// Nested rows of table columns packed over their table against packing over a derived source, for rows of 3, 10, and 30 fields: a collection in an order and one row by a key, which packing reads from the table, and the first row of any order and in an order without an index, which packing reads from a derived source.
// It measures the planning time and the time of a round trip for one parent, the time in PostgreSQL and of a round trip for all parents, and the size of the SQL.

import type { Run } from "../harness"
import { measureExecution, measureRoundTrip, runBenchmark } from "../harness"
import type { NestedTable } from "../nested-rows"
import { createNestedTables, packColumn, packRow } from "../nested-rows"
import { findMedian } from "../statistics"

/** Number of measurements for all parents of each variant, even so that each variant runs first equally often. */
const rounds = 6

/** Number of plans and of round trips for one parent of each variant. */
const runs = 300

/** Query of the nested rows of a parent. */
interface Scenario {
  readonly name: string
  readonly many: boolean
  /** Condition of the nested rows `c` of the parent `p`. */
  readonly condition: string
  /** Column of `c` that sorts the rows. */
  readonly order?: string
  readonly limit?: string
}

const scenarios: readonly Scenario[] = [
  { name: "collection", many: true, condition: "c.parent_id = p.id", order: "position" },
  { name: "row by a key", many: false, condition: "c.id = p.id" },
  {
    name: "first row of any order",
    many: false,
    condition: "c.parent_id = p.id",
    limit: "LIMIT 1",
  },
  {
    name: "first row in an order",
    many: false,
    condition: "c.parent_id = p.id",
    order: "position",
    limit: "LIMIT 1",
  },
]

/** Builds the query of parents with the packed rows of `scenario` from `table`, read from a derived source when `derived`. */
function buildQuery(table: NestedTable, scenario: Scenario, derived: boolean): string {
  const { many, condition, order, limit = "" } = scenario
  const source = derived ? "s" : "c"
  const row = packRow(table.fields, field => packColumn(field, source))
  const rows = `FROM ${table.name} AS c WHERE ${condition}`
  const sorted = order !== undefined && !many ? `ORDER BY c.${order} ${limit}` : limit
  const packed = many ? `coalesce(json_agg(${row} ORDER BY ${source}.${order}), '[]'::json)` : row
  const columns = table.fields.map(field => `c.${field.name}`)
  if (order !== undefined) {
    columns.push(`c.${order}`)
  }
  const nested = derived
    ? `SELECT ${packed} FROM (SELECT ${columns.join(", ")} ${rows} ${sorted}) AS s`
    : `SELECT ${packed} ${rows} ${sorted}`
  return `SELECT p.id, (${nested}) AS items FROM parent AS p`
}

/** Time of planning `text`, in milliseconds. */
async function measurePlanning(run: Run, text: string): Promise<number> {
  const rows = await run(`EXPLAIN (SUMMARY, FORMAT JSON) ${text}`)
  return JSON.parse(rows[0]![0]!)[0]["Planning Time"]
}

await runBenchmark(async run => {
  for (const table of await createNestedTables(run)) {
    for (const scenario of scenarios) {
      const variants = [false, true].map(derived => ({
        name: derived ? "derived source" : "table",
        query: buildQuery(table, scenario, derived),
        executions: [] as number[],
        roundTrips: [] as number[],
        plannings: [] as number[],
        times: [] as number[],
      }))
      // The variants take turns, so that the load of the server and the cache affect them equally.
      const takeTurns = (index: number) => (index % 2 === 0 ? variants : variants.toReversed())
      for (let index = 0; index < rounds; index++) {
        for (const { query, executions, roundTrips } of takeTurns(index)) {
          executions.push(await measureExecution(run, query))
          roundTrips.push((await measureRoundTrip(run, query)).time)
        }
      }
      for (let index = 0; index < runs; index++) {
        for (const { query, plannings, times } of takeTurns(index)) {
          const one = `${query} WHERE p.id = 1`
          plannings.push(await measurePlanning(run, one))
          const start = performance.now()
          await run(one)
          times.push(performance.now() - start)
        }
      }
      for (const { name, query, executions, roundTrips, plannings, times } of variants) {
        console.log(
          `${String(table.fields.length).padStart(2)} fields, ${scenario.name.padEnd(22)}, ${name.padEnd(14)}: PostgreSQL ${findMedian(executions).toFixed(2)} ms, round trip ${findMedian(roundTrips).toFixed(2)} ms, SQL of ${query.length} characters; one parent: planning ${findMedian(plannings).toFixed(3)} ms, round trip ${findMedian(times).toFixed(3)} ms`,
        )
      }
    }
  }
})
