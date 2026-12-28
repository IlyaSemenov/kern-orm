// After-commit hooks of Orchid in the transactions of Kern: `$afterCommit`, and those of tables and queries, such as `afterCreateCommit`.

import type { Database } from "kern-db"
import type { Query } from "orchid-orm"
import { AfterCommitError } from "orchid-orm"

import type { CommitScope } from "./orchid-types"

/** What Orchid pushes at once: a hook of `$afterCommit`, or hooks of one run of a query with their arguments. */
type PushedHooks = CommitScope["hooks"][number]

/** After-commit hook of a table or a query, which receives the records of the query. */
type QueryCommitHook = Extract<PushedHooks, { hooks: unknown }>["hooks"][number]

/**
 * Creates the after-commit scope of Orchid, whose list passes every hook on to `afterCommit` of `database`: contributing/decisions/transactions/orchid-adapter.md
 *
 * Kern then adds a hook to the level that is current when Orchid pushes it, so one scope serves every transaction.
 */
export function createCommitScope(database: Database): CommitScope {
  // Orchid pushes the hooks of the nested writes of a query right after its own, with the same records, which are an array of their own for each run.
  let last: { records: unknown[]; hooks: QueryCommitHook[] } | undefined
  const list = {
    push(pushed: PushedHooks) {
      if ("hook" in pushed) {
        const { hook } = pushed
        database.afterCommit(async () => hook())
        return
      }
      const { result: records, q: query, hooks } = pushed
      if (last?.records === records) {
        last.hooks.push(...hooks)
        return
      }
      const all = [...hooks]
      database.afterCommit(() => runQueryHooks(records, query, all))
      last = { records, hooks: all }
      // Orchid pushes both synchronously, and the list must not keep the hooks of a finished transaction.
      queueMicrotask(() => {
        last = undefined
      })
    },
  }
  // Orchid only pushes to the list here: it reads the list in its native transactions, which the adapter does not run.
  return { hooks: list as unknown as CommitScope["hooks"] }
}

/**
 * Runs the after-commit hooks of one query at once, as Orchid does, and waits for all of them.
 *
 * Their errors go in one `AfterCommitError` to the handlers of `catchAfterCommitError` of the query; without a handler, it rejects with that error.
 * When handlers fail, it rejects with an `AggregateError` of their errors once all handlers settled.
 */
async function runQueryHooks(
  records: unknown[],
  query: Query,
  hooks: readonly QueryCommitHook[],
): Promise<void> {
  const results = await Promise.allSettled(hooks.map(async hook => hook(records, query)))
  if (results.every(({ status }) => status === "fulfilled")) return
  const error = new AfterCommitError(
    records,
    results.map((result, index) => ({ ...result, name: hooks[index]!.name })),
  )
  const handlers = query.q.catchAfterCommitErrors
  if (!handlers) throw error
  const outcomes = await Promise.allSettled(handlers.map(async handler => handler(error)))
  const failures = outcomes
    .filter(outcome => outcome.status === "rejected")
    .map(({ reason }) => reason)
  if (failures.length > 0) {
    throw new AggregateError(failures, "Handlers of catchAfterCommitError failed")
  }
}
