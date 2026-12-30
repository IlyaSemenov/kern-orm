import { AsyncLocalStorage } from "node:async_hooks"

import type {
  Database,
  DriverResult,
  PollLockOptions,
  SessionOptions,
  SqlStatement,
  StatementExecutor,
  TransactionOptions,
} from "kern-db"
import { isDatabase, QueryError } from "kern-db"
import type { InitialSqlQueryState } from "kern-db/builder"
import { SqlQuery, startSqlQuery } from "kern-db/builder"

import type { RawSqlNode, StatementNode } from "../ast/nodes"
import type { CompiledQuery } from "../compiler/postgres/compile"
import { compileStatement, compileTextStatement } from "../compiler/postgres/compile"
import { toRawSqlNode } from "../expression/sql"
import { lowerStatement, lowerTextStatement } from "../lowering/lower"
import type { QueryBinding } from "../query/binding"
import { recoverKey } from "../query/binding"
import { canSkipStatement } from "../query/can-skip-statement"
import type { TransformedQuery, TransformedQueryState } from "../query/conversion"
import type { MutationQuery, MutationQueryState } from "../query/mutation"
import type { QueryRows } from "../query/query-source"
import type { RecordQuery, RecordQueryState, SelectionState } from "../query/record"
import { startRecordQuery } from "../query/record"
import { createQueryContexts } from "../query/relations"
import type { QueryResult } from "../query/rows"
import type { BoundSelectQuery, QueryOf } from "../query/select"
import { bindQuery, startQuery } from "../query/select"
import type { Selection } from "../query/selection"
import type { EmptyRecord, QueryStateOf, StateOf, TableQueryState } from "../query/state"
import { decodeStatement } from "../result/result"
import type {
  SchemaRelations,
  TableContext,
  UsableRelation,
  UsedRelation,
} from "../schema/relation"
import { collectDefinitions } from "../schema/relation"
import type { AnySchema, Schema, SchemaObject, SequenceEntries, Tables } from "../schema/schema"
import { defineEntries, schemaRelations } from "../schema/schema"
import type { Sequences } from "../schema/sequence"
import type { AnyDeclaredSource, AnyRowSource, AnyTable, ColumnShape } from "../table/table"
import { checkSchemaName } from "../utils/schema-name"

import { executeStatement } from "./error-hint"
import type { KeepInsertNode, KeepInsertRun } from "./keep"
import { isKeepInsert, prepareKeepInsert } from "./keep"

/** Physical placement of the tables and sequences of a schema bound to a database. */
export interface BindOptions {
  /** PostgreSQL schema of the tables and sequences whose declarations name none, and of the enums whose names have none; a function is called on every query, such as to resolve the current tenant. */
  schemaName?: string | (() => string)
}

/**
 * Schema bound to a database with `bindSchema`.
 *
 * Its table entries start queries bound to it, which execute when awaited, and its sequences are bound to it.
 */
export type Db<
  T extends Tables,
  S extends Sequences = EmptyRecord,
  R extends SchemaRelations = EmptyRecord,
> = DbEntries<T, R> & SequenceEntries<S> & DbMethods<T, R, Schema<T, S, R>>

/** Bound query entry points; each access starts a query over a new table occurrence, of the one row of a singleton table. */
type DbEntries<T extends Tables, R extends SchemaRelations> = {
  readonly [K in keyof T]: BoundSelectQuery<TableQueryState<T[K], TableContext<R, K>>>
}

/** Bound or unbound query over a table of `T`, also converted by `transform`, of `$select`, or that changes the rows of a table of `T`, that selects records only of relations of `R`. */
type DbQuery<T extends Tables, R extends SchemaRelations> =
  | QueryOf<DbQueryState<DbSource<T[keyof T]>, UsableRelation<R>>>
  | TransformedQuery<
      TransformedQueryState<DbSource<T[keyof T]>, unknown, UsableRelation<R>>,
      QueryBinding
    >
  | RecordQuery<RecordQueryState<unknown, UsableRelation<R>>, QueryBinding>
  | MutationQuery<DbMutationState<T[keyof T] & AnyTable, UsableRelation<R>>, QueryBinding>

/** Source of a query that a `Db` of tables `T` executes: a table of it, or the rows of a query of one; `AnyDb` takes any source. */
type DbSource<T extends AnyRowSource> = AnyDeclaredSource extends T
  ? AnyRowSource
  : T | QueryRows<ColumnShape, T>

/** State of a query that a `Db` can execute: over table `T`, selecting records only of relations `U`. */
export interface DbQueryState<
  T extends AnyRowSource,
  U extends UsedRelation,
> extends QueryStateOf<T> {
  readonly uses: U
}

/** State of an insert, update, or delete query that a `Db` can execute: of table `T`, selecting records only of relations `U`. */
export interface DbMutationState<
  T extends AnyTable,
  U extends UsedRelation,
> extends MutationQueryState {
  readonly table: T
  readonly uses: U
}

interface DbMethods<T extends Tables, R extends SchemaRelations, BoundSchema extends AnySchema> {
  readonly $schema: BoundSchema
  /**
   * Database that the `Db` is bound to.
   *
   * Reading it calls the function given to `bindSchema` instead of a database, as a statement does, such as to resolve the database of the current context.
   */
  readonly $database: Database
  /**
   * PostgreSQL schema of the tables and sequences whose declarations name none, and of the enums whose names have none, or `undefined` for a `Db` bound without `schemaName`.
   *
   * Reading it calls the function of `schemaName`, as compiling a query does, such as to resolve the schema of the current tenant.
   */
  readonly $schemaName: string | undefined
  // Generic like `$execute`, so that comparing `Db` types compares its type parameter rather than the members of queries.
  /**
   * Compiles a query over the tables of the schema into SQL text and parameters.
   *
   * A query bound to another `Db`, and a query of a relation that the schema does not have, at any depth, are rejected.
   */
  $compile<Q extends DbQuery<T, R>>(query: Q): SqlStatement
  // The whole query is inferred rather than its state, so that a union of queries, such as of an optional query and a required one, gives the union of their results.
  /**
   * Executes a query over the tables of the schema.
   *
   * A query bound to another `Db`, and a query of a relation that the schema does not have, at any depth, are rejected.
   */
  $execute<Q extends DbQuery<T, R>>(query: Q): Promise<QueryResult<StateOf<Q>>>
  // Independent of `T` and `R`, so that it is the same in every `Db`; like an awaited query, its query is checked when it runs.
  /**
   * Starts a query of one record whose fields are the values of the expressions and of the fixed fields and the results of the queries of `selection`, selected in one statement when awaited.
   *
   * A query of `selection` is unbound or bound to this `Db`, and the value of its field is the result it gives when executed, such as an array of records or one value.
   */
  $select<Sel extends Selection>(selection: Sel): RecordQuery<SelectionState<Sel>, "bound">
  /**
   * Starts a query of the SQL statement of the template, which resolves to the number of the rows of its command tag when awaited, such as the rows that an `UPDATE` changes; `select`, `get`, and `pluck` return the fields of its rows instead.
   *
   * Interpolated values become query parameters, `sql` fragments and expressions stay SQL, a table or a sequence of the `Db`, such as `db.form`, becomes its name, qualified by the PostgreSQL schema of its declaration, or else of the `Db`, and another query becomes a subquery, as in `sql`.
   */
  readonly $query: DbSqlQueryTemplate
  /**
   * Returns the template that starts a query of a SQL statement on `executor`, such as a driver, a connection, or an object with `execute` of its own: `` db.$queryOn(connection)`SELECT 1 FROM ${db.form}` ``.
   *
   * The template takes the same interpolations as `$query`, but the statement runs where `execute` of the executor runs it, rather than where the `Db` runs its queries: a `Database` runs it in its ambient transaction or session, a driver on any pooled connection, and a connection on itself.
   */
  $queryOn(executor: StatementExecutor): DbSqlQueryTemplate
  /**
   * Executes a script of statements without parameters, such as DDL separated by semicolons, in the ambient transaction or session, or on the pool outside of one; outside a transaction, PostgreSQL runs them in one implicit transaction.
   *
   * The script must not start or end transactions, which the database tracks.
   */
  $script(text: string): Promise<void>
  /**
   * Executes the script of the template as `$script` of its text does.
   *
   * It interpolates what `$query` does, such as tables and sequences of the `Db`, and rejects whatever gives the statement a parameter, such as a value, since a script has no parameters.
   */
  $script(strings: TemplateStringsArray, ...values: unknown[]): Promise<void>
  /**
   * Runs `callback` in a transaction of the database, shared by every schema bound to it.
   *
   * Inside an existing transaction, it starts a nested transaction.
   */
  $transaction<Result>(
    callback: () => PromiseLike<Result>,
    options?: TransactionOptions,
  ): Promise<Result>
  /**
   * Runs `callback` in the current transaction without a nested transaction, or in a new transaction of the database outside of one.
   *
   * A rejection of a callback that joined a transaction does not undo its changes: the enclosing transaction commits them unless it fails too.
   * A test transaction is not a transaction to join: there, it starts a nested transaction where it starts a transaction in production.
   */
  $ensureTransaction<Result>(callback: () => PromiseLike<Result>): Promise<Result>
  /**
   * Runs `callback` once the current transaction of the database has committed, such as to send a notification of its changes; a transaction or a nested transaction around the call that rolls back drops it.
   *
   * It throws where `$isInTransaction()` is `false`; to add a callback in code that also runs outside a transaction, use `$ensureTransaction`.
   * The callbacks run one after another in the order of the calls, outside the transaction and in the async context of the call of the outermost `$transaction`, which resolves after them; a callback that should not delay it does not return its promise.
   * An error of a callback goes to `onAfterCommitError` of the database and does not reject `$transaction`, whose changes are committed.
   * The callbacks do not run when `$transaction` rejects, also when its connection failed during `COMMIT` and the changes may have been committed, or when the process ends before them.
   * In a test transaction, they run after the outermost transaction of the code under test, as in production, and their queries roll back with the test.
   */
  $afterCommit(callback: () => void | PromiseLike<unknown>): void
  /** Tells whether the code runs in a transaction of the database, not counting test transactions, so that code under test sees what it sees in production. */
  $isInTransaction(): boolean
  /**
   * Tells whether a statement of the code runs in a transaction block of PostgreSQL, counting test transactions, such as to choose a statement that PostgreSQL rejects there, `CREATE INDEX CONCURRENTLY`.
   *
   * It is `false` in a session outside its transactions.
   */
  $isInTransactionBlock(): boolean
  /**
   * Runs `callback` in a session of the database: on one connection outside a transaction, such as for statements that PostgreSQL rejects in a transaction block and that share a setting of the connection, such as its search path.
   *
   * Statements of every schema bound to the database join the session automatically, each in a transaction of its own, and `$transaction` in the callback starts a transaction on the connection of the session.
   * A rejection of `callback` undoes nothing.
   * It rejects inside a transaction, also a test transaction, inside another session, and on a database created with `test: true` outside the tests that commit.
   */
  $session<Result>(callback: () => PromiseLike<Result>, options?: SessionOptions): Promise<Result>
  /**
   * Takes the advisory lock of `key` until the transaction of the database ends, waiting while another transaction or session holds it, such as to keep processes from running the same job at once.
   *
   * It rejects where `$isInTransaction()` is `false`, since outside a transaction the lock would end with its statement; in a session, take the lock with `$tryLock`, which does not wait.
   * A nested transaction that rolls back releases the locks it took.
   */
  $lock(key: string): Promise<void>
  /**
   * Takes the advisory lock of `key` unless another transaction or session holds it, and tells whether it took it, such as to skip a job that another process is running.
   *
   * In a transaction of the database, it holds the lock until the transaction ends, as `$lock` does; in a session outside its transactions, until the session ends.
   * It rejects outside both, since the lock would end with its statement; a test transaction alone does not count.
   */
  $tryLock(key: string): Promise<boolean>
  /**
   * Takes the advisory lock of `key` in a session of the database until the session ends, calling `$tryLock` again after a pause until it takes the lock, such as to let one process at a time run statements outside a transaction.
   *
   * It rejects outside a session, and in a transaction, where `$lock` waits for the lock.
   * Once `signal` of `options` aborts, such as `AbortSignal.timeout(60_000)`, it makes no more attempts and rejects with the reason of the signal, unless the attempt that is running takes the lock.
   */
  $pollLock(key: string, options?: PollLockOptions): Promise<void>
}

/** Tagged template that starts a query of SQL text of a `Db`, which interpolates its tables and sequences: `$query` of a `Db`, and the template that its `$queryOn` returns. */
export type DbSqlQueryTemplate = (
  strings: TemplateStringsArray,
  ...values: unknown[]
) => SqlQuery<InitialSqlQueryState>

/**
 * `Db` of schema `S`, such as the type of a parameter of code shared by several schemas.
 *
 * A `Db` of a schema that includes `S` is a `Db` of `S` too.
 */
export type DbOf<S extends AnySchema> = Db<S["$tables"], S["$sequences"], S[typeof schemaRelations]>

/** Members shared by every bound schema, with table and sequence descriptors available through `$schema.$tables` and `$schema.$sequences`. */
export type AnyDb = DbMethods<Tables, SchemaRelations, AnySchema>

/**
 * Binds a schema to a database; `schemaName` of the options is the default PostgreSQL schema of its tables, views, sequences, and enums.
 *
 * Schemas bound to the same database, such as tenant and SaaS schemas, share its connections and transactions.
 * Given a function instead of a database, such as one that reads it from dependency injection, the `Db` calls it for each statement that it runs on the database and at the start of each transaction, session, and lock, in the async context of the caller.
 * The function must return the same database within a transaction or session; in the callback of a transaction or session of the `Db`, a statement for which it returns another database rejects.
 */
export function bindSchema<T extends Tables, S extends Sequences, R extends SchemaRelations>(
  schema: Schema<T, S, R>,
  database: Database | (() => Database),
  options: BindOptions = {},
): Db<T, S, R> {
  // The tables and sequences that the statements of the Db may name.
  const objects = new Set<SchemaObject>(Object.values(schema.$tables))
  for (const sequence of Object.values(schema.$sequences)) {
    objects.add(sequence)
  }
  const relations = schema[schemaRelations]
  const definitions = collectDefinitions(relations)
  // Changing the options object after binding does not change the Db.
  const { schemaName } = options
  if (typeof schemaName !== "function") {
    checkSchemaName(schemaName)
  }
  /** Resolves the PostgreSQL schema of the Db, checking each name that the function of `schemaName` returns. */
  function resolveSchemaName(): string | undefined {
    if (typeof schemaName !== "function") {
      return schemaName
    }
    const name = schemaName()
    checkSchemaName(name)
    return name
  }
  const { resolveDatabase, executor, track } = createDatabaseResolver(database)

  /** Rejects a query of SQL text and a query bound to another `Db`. */
  function checkQuery(query: DbQuery<T, R>): void {
    // A query of SQL text has no node: it compiles its statement from its own source.
    if (query instanceof SqlQuery) {
      throw new TypeError(
        "A query of SQL text executes when it is awaited and compiles with its toSQL, not with $execute or $compile",
      )
    }
    if (query.db !== undefined && query.db !== db) {
      throw new Error("Cannot run a query bound to another Db")
    }
  }

  /** Compiles the statement of `node` as this `Db` runs it, with the tables of the PostgreSQL schema that it resolves after lowering. */
  function compileNode(node: DbQuery<T, R>["node"]): CompiledQuery {
    return compileLowered(lowerNode(node), resolveSchemaName(), node.comment)
  }

  function lowerNode(node: DbQuery<T, R>["node"]): StatementNode {
    return lowerStatement(node, definitions, db)
  }

  function compileLowered(
    statement: StatementNode,
    schemaName: string | undefined,
    comment: string | undefined,
  ): CompiledQuery {
    return compileStatement(statement, { schemaName }, objects, db, comment)
  }

  /** Compiles the statement of SQL text of `node` as this `Db` runs it: with the PostgreSQL schema that it resolves at this compilation, naming only its tables and sequences. */
  function compileText(node: RawSqlNode): SqlStatement {
    return compileTextStatement(
      lowerTextStatement(node, definitions, db),
      { schemaName: resolveSchemaName() },
      objects,
      db,
    )
  }

  /** Starts the query of the template of `strings` and `values` that this `Db` compiles and `target` executes. */
  function startTextQuery(
    strings: TemplateStringsArray,
    values: unknown[],
    target: StatementExecutor,
  ): SqlQuery<InitialSqlQueryState> {
    // The template rejects a value that it does not take when the query is created, so that the error points at the template.
    const node = toRawSqlNode(strings, values)
    return startSqlQuery(() => compileText(node), target)
  }

  /** Resolves the database that runs `compiled`, which rejects a row lock outside a transaction. */
  function resolveStatementDatabase(compiled: CompiledQuery): Database {
    const database = resolveDatabase()
    if (compiled.locksRows && !database.isInTransaction()) {
      throw new Error(
        "Cannot lock the rows of a query outside a transaction, where the locks would end with its statement; a test transaction alone does not count",
      )
    }
    return database
  }

  /** Resolves the database and the PostgreSQL schema of `node`, an insert that keeps the existing row, once for all its statements, which the version of the database chooses. */
  function prepareKeep(node: KeepInsertNode): { database: Database; insert: KeepInsertRun } {
    const database = resolveDatabase()
    const schemaName = resolveSchemaName()
    const insert = prepareKeepInsert(node, database, lowerNode, statement =>
      compileLowered(statement, schemaName, node.comment),
    )
    return { database, insert }
  }

  const methods = {
    async [recoverKey](
      this: DbQuery<T, R>,
      predicate: (error: QueryError) => boolean,
      handler: (error: QueryError) => unknown,
    ) {
      checkQuery(this)
      const { node } = this
      if (isKeepInsert(node)) {
        const { database, insert } = prepareKeep(node)
        return recoverStatement(database, insert.compiled, predicate, handler, insert)
      }
      const compiled = compileNode(node)
      const database = resolveStatementDatabase(compiled)
      if (canSkipStatement(node)) return decodeStatement(compiled, noRows)
      return recoverStatement(database, compiled, predicate, handler)
    },
    $schema: schema,
    get $database() {
      return resolveDatabase()
    },
    get $schemaName() {
      return resolveSchemaName()
    },
    $compile(query) {
      checkQuery(query)
      const { text, parameters } = compileNode(query.node)
      return { text, parameters }
    },
    async $execute<Q extends DbQuery<T, R>>(query: Q) {
      checkQuery(query)
      const { node } = query
      if (isKeepInsert(node)) {
        const { database, insert } = prepareKeep(node)
        const result = await (insert.needsTransaction
          ? database.ensureTransaction(insert.execute)
          : insert.execute())
        return decodeStatement(insert.compiled, result) as QueryResult<StateOf<Q>>
      }
      const compiled = compileNode(node)
      const database = resolveStatementDatabase(compiled)
      // Also a query whose statement is skipped is compiled and checked before, so that its row lock still requires a transaction.
      const result = canSkipStatement(node) ? noRows : await executeStatement(database, compiled)
      return decodeStatement(compiled, result) as QueryResult<StateOf<Q>>
    },
    $select: selection => startRecordQuery(selection, db),
    $query: (strings, ...values) => startTextQuery(strings, values, executor),
    $queryOn(target) {
      // A template called without an executor, such as db.$queryOn`SELECT 1`, passes its strings here.
      if (
        typeof (target as Partial<StatementExecutor> | null | undefined)?.execute !== "function"
      ) {
        throw new TypeError(
          "$queryOn() takes an object with an execute method, such as a driver or a connection, and returns the template of a statement: db.$queryOn(executor)`SELECT 1`",
        )
      }
      return (strings, ...values) => startTextQuery(strings, values, target)
    },
    async $script(script: string | TemplateStringsArray, ...values: unknown[]) {
      if (typeof script === "string") {
        return resolveDatabase().script(script)
      }
      const { text, parameters } = compileText(toRawSqlNode(script, values))
      if (parameters.length > 0) {
        throw new Error(
          "A script has no parameters, so it takes no values, also in the queries and sql fragments that it interpolates",
        )
      }
      return resolveDatabase().script(text)
    },
    // Async, so that an exception of the function passed to bindSchema rejects the promise.
    async $transaction(callback, options) {
      const database = resolveDatabase()
      return database.transaction(track(database, callback), options)
    },
    async $ensureTransaction(callback) {
      const database = resolveDatabase()
      return database.ensureTransaction(track(database, callback))
    },
    $afterCommit: callback => resolveDatabase().afterCommit(callback),
    $isInTransaction: () => resolveDatabase().isInTransaction(),
    $isInTransactionBlock: () => resolveDatabase().isInTransactionBlock(),
    async $session(callback, options) {
      const database = resolveDatabase()
      return database.session(track(database, callback), options)
    },
    $lock: async key => resolveDatabase().lock(key),
    $tryLock: async key => resolveDatabase().tryLock(key),
    $pollLock: async (key, options) => resolveDatabase().pollLock(key, options),
  } satisfies DbMethods<T, R, Schema<T, S, R>> & { [recoverKey]: unknown }
  const contexts = createQueryContexts(Object.keys(schema.$tables), relations)
  const db: Db<T, S, R> = defineEntries(
    methods,
    schema.$tables,
    key => bindQuery(startQuery(schema.$tables[key]!, contexts[key]!), db),
    schema.$sequences,
    true,
  )
  return db
}

/**
 * Executes `compiled` on `database`, by `insert` for an insert that keeps the existing row, and resolves to the result of `handler` when its statement fails with a `QueryError` that `predicate` accepts.
 *
 * The nested transaction holds only the statement, or the statements of an insert that needs a transaction, so that an error of decoding its result does not roll back its changes, as when the query is awaited.
 */
async function recoverStatement(
  database: Database,
  compiled: CompiledQuery,
  predicate: (error: QueryError) => boolean,
  handler: (error: QueryError) => unknown,
  insert?: KeepInsertRun,
): Promise<unknown> {
  // Only an error of the statement reaches `predicate`, not one of the savepoint, such as of its rollback.
  let statementError: QueryError | undefined
  const run = async () => {
    try {
      return await (insert === undefined ? executeStatement(database, compiled) : insert.execute())
    } catch (error) {
      if (error instanceof QueryError) {
        statementError = error
      }
      throw error
    }
  }
  let result: DriverResult
  try {
    // Also a test transaction alone gets a nested transaction: its level would wrap the statement in a savepoint of its own, whose errors `run` would take for those of the statement.
    result =
      insert?.needsTransaction || database.isInTransactionBlock()
        ? await database.transaction(run)
        : await run()
  } catch (error) {
    if (
      statementError &&
      error === statementError &&
      isRecoverableStatementError(statementError) &&
      predicate(statementError) === true
    ) {
      return handler(statementError)
    }
    throw error
  }
  return decodeStatement(compiled, result)
}

/** Tells whether `recover` may pass `error` to its check: a serialization failure and a deadlock reject, so that the caller runs the transaction again. */
function isRecoverableStatementError(error: QueryError): boolean {
  return error.code !== "40001" && error.code !== "40P01"
}

/** Empty driver result, which `$execute` decodes instead of running a statement that `canSkipStatement` takes. */
const noRows: DriverResult = /* @__PURE__ */ Object.freeze({
  command: null,
  count: 0,
  columns: [],
  rows: [],
})

/** Resolution of the database of a `Db`, which tracks the database of the callbacks of its transactions and sessions. */
interface DatabaseResolver {
  /** Returns the database of the `Db`, calling its function, if any, and rejecting a result that is not a database or another database inside the callback of a transaction or session of the `Db`. */
  resolveDatabase(): Database
  /** Executor of the queries of SQL text of the `Db`, which resolves the database when a query executes rather than when it is built. */
  executor: StatementExecutor
  /** Wraps the callback of `$transaction`, `$ensureTransaction`, or `$session` of the `Db` on `database`, so that `resolveDatabase` in it rejects another database. */
  track<Result>(database: Database, callback: () => PromiseLike<Result>): () => PromiseLike<Result>
}

/**
 * Creates the resolver of `database`, the database given to `bindSchema` or a function that returns it.
 *
 * Only the callbacks of the transactions and sessions of the `Db` are checked: a transaction of its database or of another `Db` is not known here, and checking it would require kern-db to expose the transactions of every database in the async context.
 */
function createDatabaseResolver(database: Database | (() => Database)): DatabaseResolver {
  if (typeof database !== "function") {
    return { resolveDatabase: () => database, executor: database, track: (_, callback) => callback }
  }
  const getDatabase = database
  // The database of the innermost callback of a transaction or session of the Db in the async context.
  const started = new AsyncLocalStorage<Database>()
  function resolveDatabase(): Database {
    const resolved = getDatabase()
    if (!isDatabase(resolved)) {
      throw new TypeError("The function passed to bindSchema must return a database")
    }
    const current = started.getStore()
    if (current !== undefined && current !== resolved) {
      throw new Error(
        "The function passed to bindSchema returned another database inside the callback of a transaction or session of the Db; it must return the same database there",
      )
    }
    return resolved
  }
  return {
    resolveDatabase,
    executor: { execute: statement => resolveDatabase().execute(statement) },
    track: (resolved, callback) =>
      started.getStore() === resolved
        ? callback
        : () => started.run(resolved, resolveCallback, callback),
  }
}

/**
 * Calls `callback` of a transaction or a session and returns the promise of its result; called in the async context that tracks the database of the callback.
 *
 * A callback may return a thenable that is not a promise, such as a query, which executes when its `then` is called; resolving it here executes it in that context, where another database is rejected.
 */
function resolveCallback<Result>(callback: () => PromiseLike<Result>): Promise<Result> {
  return Promise.resolve(callback())
}
