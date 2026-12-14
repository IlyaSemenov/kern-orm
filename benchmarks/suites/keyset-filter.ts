// The condition of `after`, of the rows after the values of the sort keys of a query, as `createKeysetFilter` builds it, against its alternatives: time in PostgreSQL of a page of 20 rows after row 15100 of 30000, or after a score of NULL and row 15000, read through an index of the sort keys, the rows that the scan reads and the condition removes, those up to the values, and the buffer blocks that it reads, which also count the pages of the index that its scan passes over.
// A comparison of rows bounds the scan by the columns of the index up to the first that it leaves out, and a bound of the first sort keys by those columns, while PostgreSQL reads a condition that is only alternatives of `OR`, or that compares an expression that the index does not hold, from the start of the index.

import type { Run } from "../harness"
import { measureExecution, runBenchmark } from "../harness"

/** Sort keys of a page and the conditions of the rows after the values of a row, rank or score 100 and id 15100, or the score of NULL and id 15000; the first condition is the one that `createKeysetFilter` builds. */
interface Order {
  readonly name: string
  readonly orderBy: string
  readonly conditions: readonly (readonly [name: string, sql: string])[]
}

const orders: readonly Order[] = [
  {
    name: "one direction",
    orderBy: "rank, id",
    conditions: [
      ["rows", "(rank, id) > (100, 15100)"],
      ["alternatives", "rank > 100 OR (rank = 100 AND id > 15100)"],
      ["bound and alternatives", "rank >= 100 AND (rank > 100 OR id > 15100)"],
    ],
  },
  {
    name: "mixed directions",
    orderBy: "rank, id DESC",
    conditions: [
      ["bound and alternatives", "rank >= 100 AND (rank > 100 OR id < 15100)"],
      ["alternatives", "rank > 100 OR (rank = 100 AND id < 15100)"],
      ["rows of swapped sides", "(rank, 15100) > (100, id)"],
    ],
  },
  {
    name: "NULL first",
    orderBy: "score NULLS FIRST, id",
    conditions: [
      ["rows", "(score, id) > (100, 15100)"],
      ["rows with the rank of NULL", "(score IS NOT NULL, score, id) > (true, 100, 15100)"],
    ],
  },
  {
    name: "NULL last",
    orderBy: "score, id",
    conditions: [
      ["alternatives", "score > 100 OR score IS NULL OR (score = 100 AND id > 15100)"],
      ["rows with the rank of NULL", "(score IS NULL, score, id) > (false, 100, 15100)"],
    ],
  },
  {
    name: "rank, NULL last",
    orderBy: "score IS NULL, score, id",
    conditions: [["rows", "(score IS NULL, score, id) > (false, 100, 15100)"]],
  },
  {
    name: "rank of NULL last",
    orderBy: "score IS NULL, score, id",
    conditions: [
      ["rows of the rank", "score IS NULL AND id > 15000"],
      ["rows without the column", "(score IS NULL, id) > (true, 15000)"],
    ],
  },
  {
    name: "rank of NULL first",
    orderBy: "score IS NOT NULL, score, id",
    conditions: [
      ["rows without the column", "(score IS NOT NULL, id) > (false, 15000)"],
      ["alternatives", "score IS NOT NULL OR (score IS NULL AND id > 15000)"],
    ],
  },
]

/** Rows that the condition of the scan of `text` removes, which the scan reads besides the rows of its result, and the buffer blocks that it reads, which also count the pages of the index that its scan passes over. */
async function countReads(run: Run, text: string): Promise<{ removed: number; blocks: number }> {
  const rows = await run(`EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON) ${text}`)
  let removed = 0
  const visit = (plan: Record<string, unknown>): void => {
    removed += (plan["Rows Removed by Filter"] as number | undefined) ?? 0
    for (const child of (plan.Plans as Record<string, unknown>[] | undefined) ?? []) {
      visit(child)
    }
  }
  const plan = JSON.parse(rows[0]![0]!)[0].Plan
  visit(plan)
  return { removed, blocks: plan["Shared Hit Blocks"] + plan["Shared Read Blocks"] }
}

await runBenchmark(async run => {
  await run("CREATE TABLE item (id integer PRIMARY KEY, rank integer NOT NULL, score integer)")
  // 150 rows of each rank; every third row has no score, and the others have 100 rows of each score, such as row 15100 of score 100.
  await run(
    "INSERT INTO item SELECT n, n % 200, CASE WHEN n % 3 > 0 THEN n % 200 END FROM generate_series(1, 30000) AS n",
  )
  await run("CREATE INDEX item_rank ON item (rank, id)")
  await run("CREATE INDEX item_rank_descending ON item (rank, id DESC)")
  await run("CREATE INDEX item_score ON item (score, id)")
  await run("CREATE INDEX item_score_first ON item (score NULLS FIRST, id)")
  await run("CREATE INDEX item_score_rank ON item ((score IS NULL), score, id)")
  await run("CREATE INDEX item_score_rank_first ON item ((score IS NOT NULL), score, id)")
  await run("ANALYZE item")
  for (const { name, orderBy, conditions } of orders) {
    for (const [condition, sql] of conditions) {
      const text = `SELECT id FROM item WHERE ${sql} ORDER BY ${orderBy} LIMIT 20`
      const time = await measureExecution(run, text)
      const { removed, blocks } = await countReads(run, text)
      console.log(
        `${name.padEnd(18)}, ${condition.padEnd(26)}: PostgreSQL ${time.toFixed(3)} ms, ${String(removed).padStart(5)} rows removed, ${String(blocks).padStart(3)} blocks`,
      )
    }
  }
})
