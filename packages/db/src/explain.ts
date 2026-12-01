// Test helper that explains a statement under its generic or custom plan, such as to check that the plan does not scan a table sequentially.

import type { Database } from "./database"
import type { SqlStatement } from "./driver"
import { createStatement } from "./driver"
import { compileScript, literal } from "./sql/fragment"

/** Options of `explainStatement`. */
export interface ExplainStatementOptions {
  /**
   * Plan to explain: `generic`, which PostgreSQL makes without the values of the parameters, or `custom`, which it makes for their values.
   *
   * Under `auto`, the default of `plan_cache_mode`, PostgreSQL runs custom plans for the first executions of a named prepared statement with parameters, such as of a driver that prepares its statements, and may then switch to the generic plan.
   * The drivers of kern-db send unnamed statements, which PostgreSQL plans under `auto` for the values of each execution.
   */
  plan: "generic" | "custom"
}

/** Node of a plan in the output of `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)`, with the properties of every node typed and the others as PostgreSQL writes them. */
export interface PlanNode {
  /** Kind of the node, such as `Seq Scan` or `Index Scan`. */
  readonly "Node Type": string
  /** Relation that the node names, such as the table that a scan reads or an update changes. */
  readonly "Relation Name"?: string
  /** Index that the node reads, such as of an index scan. */
  readonly "Index Name"?: string
  /** Role of the node under its parent, such as `Outer`, `Inner`, `SubPlan`, or `InitPlan`; the root has none. */
  readonly "Parent Relationship"?: string
  /** Condition of an index scan, such as `(id = $1)`. */
  readonly "Index Cond"?: string
  /** Condition that the node checks on each row, such as `(x = $1)` under the generic plan and `(x = 5)` under the custom plan. */
  readonly Filter?: string
  /** Rows that the node returned in a loop on average; with `Actual Loops` of 0, the node never ran. */
  readonly "Actual Rows": number
  readonly "Actual Loops": number
  /** Rows that `Filter` removed in a loop on average. */
  readonly "Rows Removed by Filter"?: number
  /** Rows that the recheck of a lossy index condition removed in a loop on average, such as of a bitmap heap scan. */
  readonly "Rows Removed by Index Recheck"?: number
  /** Shared buffer blocks that the node and the nodes under it found in the cache. */
  readonly "Shared Hit Blocks": number
  /** Shared buffer blocks that the node and the nodes under it read from the disk or the cache of the operating system. */
  readonly "Shared Read Blocks": number
  /** Nodes under the node, including its subplans and init plans. */
  readonly Plans?: readonly PlanNode[]
  readonly [property: string]: unknown
}

/** Plan of a statement that `explainStatement` executed. */
export interface ExplainedPlan {
  /** Output of `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)`: the object of the statement, the only element of its array, such as to print when a check of the plan fails. */
  readonly json: unknown
  /** Root node of the plan. */
  readonly plan: PlanNode
  /** Planning time in milliseconds. */
  readonly planningMs: number
  /** Execution time in milliseconds, without the planning. */
  readonly executionMs: number
  /** Shared buffer blocks that the execution found in the cache or read, those of the root node, which include the nodes under it but not triggers, such as of foreign keys. */
  readonly sharedBlocks: number
  /** Shared buffer blocks that the planning found in the cache or read, such as of the catalogs. */
  readonly planningSharedBlocks: number
  /** Returns the nodes of the plan, the root first and every node before the nodes under it, for which `predicate` returns `true`, such as `node => node["Node Type"] === "Seq Scan"`. */
  findNodes(predicate: (node: PlanNode) => boolean): PlanNode[]
}

/** Error that rolls back the transaction of a statement that `explainStatement` explained successfully. */
const rollback = /* @__PURE__ */ new Error(
  "kern-db rolls back the transaction of an explained statement",
)

/**
 * Executes `statement` with `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` under the plan of `options` and returns its plan.
 *
 * It prepares the statement under that `plan_cache_mode`, executes it once with its parameters, and rolls back, which undoes the row changes of the statement, such as of a claim.
 * It runs in a transaction of `database`, a nested one inside a transaction or a test transaction, so the statement sees the data of the enclosing transaction.
 * Effects that a rollback does not undo stay, such as of `nextval` and of a session-level advisory lock.
 * It writes the text `parameters` of the statement into the SQL, so it does not see values that a driver takes from other fields of the statement, such as of `getNativeParameters` of the postgres.js driver.
 * It rejects a statement that PostgreSQL runs as several plans or none, such as of a table with a rule that adds a statement to it or replaces it.
 */
export async function explainStatement(
  database: Database,
  statement: SqlStatement,
  options: ExplainStatementOptions,
): Promise<ExplainedPlan> {
  // PostgreSQL takes no parameter references in the arguments of `EXECUTE`, so the parameters are written as literals, which it coerces to the types of the parameters of the prepared statement as it does the text of a parameter without a type.
  const values: string[] = []
  // A parameter of the type `unknown` takes its type from the text, as a parameter that a driver sends without a type does, and PostgreSQL rejects one that the text does not use, as it rejects it from a driver; without the list, `EXECUTE` of a statement without parameters would ignore the arguments.
  const types: string[] = []
  for (const parameter of statement.parameters) {
    values.push(compileScript(literal(parameter)))
    types.push("pg_catalog.unknown")
  }
  // A random name does not collide with the prepared statements of a driver or of another call.
  const name = `kern_db_explain_${crypto.randomUUID().replaceAll("-", "")}`
  const prepare = values.length > 0 ? `PREPARE ${name}(${types.join(", ")})` : `PREPARE ${name}`
  const execute = values.length > 0 ? `EXECUTE ${name}(${values.join(", ")})` : `EXECUTE ${name}`
  let output: string | undefined
  try {
    await database.transaction(async () => {
      await database.execute(
        createStatement(`SET LOCAL plan_cache_mode = force_${options.plan}_plan`),
      )
      await database.execute(createStatement(`${prepare} AS ${statement.text}`))
      let failure: { error: unknown } | undefined
      try {
        // A nested transaction keeps the transaction usable when the statement fails, so that the prepared statement, which a rollback keeps, is deallocated on its connection.
        await database.transaction(async () => {
          const { rows } = await database.execute(
            createStatement(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${execute}`),
          )
          output = rows[0]![0]!
        })
      } catch (error) {
        failure = { error }
      }
      try {
        await database.execute(createStatement(`DEALLOCATE ${name}`))
      } catch (error) {
        throw failure
          ? new SuppressedError(error, failure.error, "Deallocating the explained statement failed")
          : error
      }
      throw failure ? failure.error : rollback
    })
  } catch (error) {
    if (error !== rollback) {
      // A failed rollback suppresses the error that requested it.
      throw error instanceof SuppressedError && error.suppressed === rollback ? error.error : error
    }
  }
  const plans: ExplainOutput[] = JSON.parse(output!)
  // A rule of a table can replace the statement with none or add statements to it, whose plans a check of the plan of the statement alone would miss.
  if (plans.length !== 1) {
    throw new Error(
      `explainStatement expected one plan of the statement, but PostgreSQL ran ${plans.length}; a rule of a table can add statements or replace the statement`,
    )
  }
  return readPlan(plans[0]!)
}

/** Output of `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` for one statement, with the properties that `explainStatement` reads. */
interface ExplainOutput {
  readonly Plan: PlanNode
  readonly Planning: { readonly "Shared Hit Blocks": number; readonly "Shared Read Blocks": number }
  readonly "Planning Time": number
  readonly "Execution Time": number
}

/** Returns the plan of the output of `EXPLAIN` for one statement. */
function readPlan(json: ExplainOutput): ExplainedPlan {
  const plan = json.Plan
  return {
    json,
    plan,
    planningMs: json["Planning Time"],
    executionMs: json["Execution Time"],
    sharedBlocks: plan["Shared Hit Blocks"] + plan["Shared Read Blocks"],
    planningSharedBlocks: json.Planning["Shared Hit Blocks"] + json.Planning["Shared Read Blocks"],
    findNodes(predicate) {
      const found: PlanNode[] = []
      const visit = (node: PlanNode) => {
        if (predicate(node)) {
          found.push(node)
        }
        for (const child of node.Plans ?? []) {
          visit(child)
        }
      }
      visit(plan)
      return found
    },
  }
}
