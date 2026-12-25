// A page of `UNION ALL` of two queries with the filter, the order, and the limit outside the union, against the filter inside each query, and the order and the limit at both places, as lowering writes them: time in PostgreSQL.

import { measureExecution, runBenchmark } from "../harness"

const parents = 20
const pageSize = 50

await runBenchmark(async run => {
  await run("CREATE TEMP TABLE author (id int PRIMARY KEY, name text NOT NULL)")
  await run("INSERT INTO author SELECT i, 'author ' || i FROM generate_series(1, 5000) AS i")
  for (const [index, table] of ["message", "event"].entries()) {
    await run(
      `CREATE TEMP TABLE ${table} (id int PRIMARY KEY, parent_id int NOT NULL, author_id int NOT NULL, content text NOT NULL)`,
    )
    // The rows of the two tables alternate, 3000 of each table for a parent.
    await run(
      `INSERT INTO ${table} SELECT 2 * i + ${index}, i % ${parents}, 1 + i % 5000, repeat('x', 100) FROM generate_series(1, 60000) AS i`,
    )
    await run(`CREATE INDEX ON ${table} (parent_id, id)`)
  }
  await run("ANALYZE author, message, event")

  // A value of a related record that each query selects, such as `message.author.get("name").expr()`.
  const author = "(SELECT a.name FROM author AS a WHERE a.id = r.author_id)"
  for (const { name, field } of [
    { name: "columns", field: "r.content" },
    { name: "a value of a related record", field: author },
  ]) {
    for (const { page, filter, offset } of [
      { page: "the first page", filter: "TRUE", offset: 0 },
      { page: "a page after a row", filter: "id < 100000", offset: 0 },
      { page: "a page after an offset of 1000", filter: "TRUE", offset: 1000 },
    ]) {
      const limit = `ORDER BY id DESC LIMIT ${pageSize + offset}`
      const createPage = (inside: string, outside: string) => {
        const queries = ["message", "event"].map(
          table =>
            `(SELECT id, field FROM (SELECT r.id, ${field} AS field FROM ${table} AS r WHERE r.parent_id = 3) AS p ${inside})`,
        )
        return `SELECT id, field FROM (${queries.join(" UNION ALL ")}) AS u ${outside} ORDER BY id DESC LIMIT ${pageSize} OFFSET ${offset}`
      }
      const outside = await measureExecution(run, createPage("", `WHERE ${filter}`))
      const inside = await measureExecution(run, createPage(`WHERE ${filter} ${limit}`, ""))
      console.log(
        `${name}, ${page}: outside ${outside.toFixed(2)} ms, inside ${inside.toFixed(2)} ms, ${(outside / inside).toFixed(1)} times faster`,
      )
    }
  }
})
