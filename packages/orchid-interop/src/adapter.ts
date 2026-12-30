import type { Database, IsolationLevel } from "kern-db"
import { QueryError } from "kern-db"
import { isTransactionControl } from "kern-db/builder"
import type { Adapter } from "orchid-orm"
import { Adapter as PostgresJsAdapter } from "orchid-orm/postgres-js"
import type { Sql } from "postgres"

import type { CodecsDefinition } from "./codecs"
import { createExecutor } from "./executor"
import type { AsyncState, AsyncStateStorage, TransactionAdapter } from "./orchid-types"

type AdapterTransactionOptions = NonNullable<Parameters<Adapter["transaction"]>[1]>

/** Rejects a feature whose transaction semantics this adapter cannot preserve. */
export function rejectUnsupported(feature: string): never {
  throw new TypeError(`The Kern Orchid adapter does not support ${feature}`)
}

/** Rejects session settings before a query or transaction can apply only part of them. */
export function assertSessionOptions(options?: Pick<AsyncState, "role" | "setConfig">): void {
  if (options?.role !== undefined || options?.setConfig !== undefined) {
    rejectUnsupported("role or setConfig options")
  }
}

/** Rejects direct transaction and savepoint commands, such as `COMMIT` of `$query`, so that they cannot end a transaction of Kern. */
export function assertNoTransactionControl(text: string): void {
  if (isTransactionControl(text)) {
    rejectUnsupported(
      "transaction control statements; use orchid.$transaction or database.transaction",
    )
  }
}

/** Creates Orchid's execution facade, which converts values with `codecs`; every transaction belongs to the supplied Kern database. */
export function createAdapter(
  database: Database,
  client: Sql,
  codecs: CodecsDefinition,
): TransactionAdapter {
  const executor = createExecutor(codecs.createRunner(database, client))
  const adapter: TransactionAdapter = {
    errorClass: QueryError,
    // Orchid reads this metadata when building columns; none of its native execution methods may run.
    driverAdapter: {
      ...codecs.driverAdapter,
      configure: () => rejectUnsupported("creating another connection pool"),
      borrow: () => rejectUnsupported("borrowing native connections"),
      release: () => rejectUnsupported("releasing native connections"),
      queryClient: () => rejectUnsupported("native query execution"),
      begin: () => rejectUnsupported("native transactions"),
      savepoint: () => rejectUnsupported("native savepoints"),
      hackySavepoint: () => rejectUnsupported("manually controlled savepoints"),
      close: () => rejectUnsupported("closing native connections"),
    },
    isInTransaction(this: Adapter): this is TransactionAdapter {
      return database.isInTransactionBlock()
    },
    assignError(to, from) {
      // Kern retains the native error as cause; on the pool, it has the fields of postgres.js, whatever the codecs.
      // Orchid expects its own field names and error class.
      const source = (from.cause ?? from) as Record<string, unknown>
      const target = to as unknown as Record<string, unknown>
      for (const key in PostgresJsAdapter.errorFields) {
        const names = PostgresJsAdapter.errorFields[key]!
        if (typeof names === "string") {
          target[key] = source[names]
        } else {
          for (const name of names) {
            if (source[name] !== undefined) {
              target[key] = source[name]
              break
            }
          }
        }
      }
      to.message = from.message
      to.code = (from as QueryError).code
      to.constraint = (from as QueryError).constraint
    },
    async query(text, values, state) {
      assertSessionOptions(state)
      assertNoTransactionControl(text)
      // pqb types rowCount as number, but its own adapters return null for DDL too.
      return (await executor.query(text, values)) as never
    },
    async arrays(text, values, state) {
      assertSessionOptions(state)
      assertNoTransactionControl(text)
      return (await executor.arrays(text, values)) as never
    },
    transaction<T>(
      storage: AsyncStateStorage | undefined,
      options: AdapterTransactionOptions | undefined,
      callback: (adapter: TransactionAdapter) => Promise<T>,
    ) {
      assertSessionOptions(options)
      if (options?.readOnly !== undefined || options?.deferrable !== undefined) {
        rejectUnsupported("readOnly or deferrable transaction options")
      }
      const isolation = options?.level?.toLowerCase()
      if (
        isolation !== undefined &&
        isolation !== "read committed" &&
        isolation !== "repeatable read" &&
        isolation !== "serializable"
      ) {
        rejectUnsupported(`transaction isolation ${options!.level}`)
      }
      return database.transaction(
        () => {
          if (!storage) return callback(adapter)
          const state = storage.getStore()
          return storage.run(
            {
              ...state,
              log: options?.log ?? state?.log,
              schema: options?.schema ?? state?.schema,
            },
            // `Promise.resolve` reads the `then` accessor of a returned query while the Orchid options of the transaction are in scope.
            () => Promise.resolve(callback(adapter)),
          )
        },
        { isolation: isolation as IsolationLevel | undefined },
      )
    },
    // The bridge runs recoverable queries in a nested Kern transaction; only recoverable writes of .none(), which bypass the then accessor of the bridge, reach Orchid's savepoints.
    // A savepoint of one callback is a nested Kern transaction; one released by a later statement has no Kern counterpart.
    savepoint: (_name, _log, callback) => database.transaction(callback),
    hackySavepoint: () =>
      rejectUnsupported(
        "recoverable writes of .none() that select relations; run the write without recovery in a transaction of its own and catch the error outside it",
      ),
    close: async () => rejectUnsupported("closing an Orchid instance; use database.close"),
    getDatabase: () => client.options.database ?? adapter.getUser(),
    getUser: () =>
      typeof client.options.user === "string"
        ? client.options.user
        : rejectUnsupported("reading dynamic user metadata"),
    getHost: () => client.options.host.join(","),
    getSearchPath: () => client.options.connection.search_path?.toString(),
    getSchema: () => undefined,
    clone: () =>
      rejectUnsupported("cloning adapters or Orchid testTransaction; use Kern test helpers"),
  }
  return adapter
}
