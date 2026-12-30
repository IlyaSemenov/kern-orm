import type { TextValue } from "kern-db"
import type { ParameterBinder } from "kern-db/builder"
import { bindParameter, cutIdentifier } from "kern-db/builder"

import type { CteNode, SourceNode } from "../../ast/nodes"
import type { AnyDb } from "../../execution/db"
import type { SchemaObject } from "../../schema/schema"
import { capitalize } from "../../utils/capitalize"

import { maxNameBytes, toSchemaPrefix } from "./identifier"
import type { Scope } from "./scope"

/** Compiled definition of a common table expression in `WITH`. */
export interface CompiledCte {
  readonly node: CteNode
  readonly name: string
  /** SQL of the definition, such as `"form_cte" AS (SELECT ...)`. */
  readonly text: string
  /** Occurrences of the sources that the definition declares at any depth, also in the definitions that it reads. */
  readonly sources: ReadonlySet<SourceNode>
}

/** Definition of `WITH` while its query is compiled, which sees no source outside it. */
export interface OpenDefinition {
  /** Occurrences of the sources declared in it so far, as `CompiledCte` holds them. */
  readonly sources: Set<SourceNode>
  /** Sources visible at its read. */
  readonly scope: Scope | undefined
  /** Definition that reads it, or `undefined` for a read outside any definition. */
  readonly outer: OpenDefinition | undefined
}

/**
 * State of one compilation shared by all queries of the statement, never by reusable nodes: parameters and the aliases of all sources.
 *
 * It binds the parameters of the fragments of the database layer that the statement interpolates, numbering them with its own.
 */
export class CompileContext implements ParameterBinder {
  readonly parameters: TextValue[] = []
  /** SQL that qualifies the names of the PostgreSQL schema of the statement, such as `"app".`, quoted once for all of them; `undefined` without a schema. */
  readonly schemaPrefix: string | undefined
  /** Whether a select statement of the compilation locks rows. */
  locksRows = false
  /** Whether a query of groups by an expression is being compiled, so that a select statement is nested in it. */
  inExpressionGroups = false
  /** Whether a query of groups by an expression has a nested query. */
  nestsInExpressionGroups = false
  /** Whether the statement is an insert of `DO UPDATE` or `DO SELECT`, which names the row proposed for insertion `excluded`. */
  namesExcludedRow = false
  /** Whether a query or a mutation is being compiled, so that a query is nested in it rather than an outermost one of SQL text. */
  nested = false
  /** Compiled definitions of `WITH` of the outermost query or mutation, each after those that it reads; `undefined` until it reads one. */
  ctes: CompiledCte[] | undefined
  /** Definition of `WITH` whose query is being compiled, or `undefined` outside one. */
  definition: OpenDefinition | undefined
  readonly #aliases: Set<string>
  /** Names of the tables of a statement that knows neither the schema of its tables nor their PostgreSQL schema, apart from those in `#aliases`. */
  #tableNames: Set<string> | undefined
  /** Names of the common table expressions of such a statement. */
  #cteNames: Set<string> | undefined
  #firstKey: object | undefined
  #firstPlaceholder = ""
  #placeholders: Map<object, string> | undefined

  constructor(
    /** PostgreSQL schema of the statement, or `undefined` without one. */
    schemaName: string | undefined,
    /** Tables and sequences that the statement may use, or `undefined` for any. */
    readonly objects: ReadonlySet<SchemaObject> | undefined = undefined,
    /** `Db` that runs the statement, the only one whose interpolated tables and sequences it may name; `undefined` for a statement of no `Db`. */
    readonly db: AnyDb | undefined = undefined,
    /** Aliases that no alias of `createAlias` takes: those that SQL text gives the sources of the statement, such as of `aliasOf`. */
    reserved?: ReadonlySet<string>,
  ) {
    this.schemaPrefix = toSchemaPrefix(schemaName)
    this.#aliases = new Set(reserved)
  }

  /**
   * Creates an alias based on `name` that is unique in the statement, so that no source shadows another one in SQL.
   *
   * The name is cut to 50 bytes and numbered when the statement already has it, so an alias fits an identifier and PostgreSQL compares aliases as created rather than truncated.
   */
  createAlias(name: string): string {
    // The driver sends a lone surrogate as U+FFFD, so names that differ only by lone surrogates must not pass as different.
    const base = cutIdentifier(name.toWellFormed(), maxNameBytes)
    let alias = base
    for (let index = 2; this.#aliases.has(alias); index++) {
      alias = `${base}_${index}`
    }
    this.#aliases.add(alias)
    return alias
  }

  // PostgreSQL reads an unqualified name as the common table expression of the name where one is visible, even where the statement means a table.
  /**
   * Creates a name of a common table expression based on `name`, that of the table of its query, which no table of the statement and no alias has.
   *
   * It cuts and numbers the name as `createAlias` does.
   */
  createCteName(name: string): string {
    const base = `${cutIdentifier(name.toWellFormed(), maxNameBytes)}_cte`
    let cteName = base
    for (let index = 2; this.#aliases.has(cteName) || this.#isTableName(cteName); index++) {
      cteName = `${base}_${index}`
    }
    this.#aliases.add(cteName)
    if (this.objects === undefined && this.schemaPrefix === undefined) {
      ;(this.#cteNames ??= new Set()).add(cteName)
    }
    return cteName
  }

  #isTableName(name: string): boolean {
    if (this.#tableNames?.has(name) === true) {
      return true
    }
    if (this.objects !== undefined) {
      for (const object of this.objects) {
        if (object.name.toWellFormed() === name) {
          return true
        }
      }
    }
    return false
  }

  /** Records that the statement names `object`, such as a table, without a PostgreSQL schema, where it does not know its tables beforehand, and rejects the name of a common table expression. */
  addTableName(object: SchemaObject): void {
    // As in `createAlias`, a lone surrogate must not make a difference.
    const name = object.name.toWellFormed()
    if (this.#cteNames?.has(name) === true) {
      throw new Error(
        `${capitalize(object.kind)} "${object.name}" has the name that toSQL gave a common table expression before it; pass schemaName to toSQL, or compile a query bound to a Db`,
      )
    }
    // The alias of a table is usually its name, which no definition takes then.
    if (!this.#aliases.has(name)) {
      ;(this.#tableNames ??= new Set()).add(name)
    }
  }

  /** Adds a parameter of the statement and returns its placeholder, rejecting more parameters than PostgreSQL takes. */
  bind(value: TextValue): string {
    return bindParameter(this.parameters, value)
  }

  // A cast, such as of `param(type, value)`, types its parameter the same at every place, so a statement binds it once, as `compileFragment` of the database layer does: a key of `GROUP BY` that a query of groups repeats in `HAVING` or `ORDER BY` compiles to equal text, which PostgreSQL requires, when all its parameters are such casts.
  // A parameter without a cast takes its type from its place, so binding it once could convert its value by the type of another place, and a lookup of every parameter slows down statements of many parameters.
  /** Binds `value` as the parameter of the cast that `key` identifies, such as its node, unless it has bound it for `key` before, and returns its placeholder. */
  bindParam(key: object, value: TextValue): string {
    if (key === this.#firstKey) {
      return this.#firstPlaceholder
    }
    // The first cast is kept apart and the map is created at the second one, so that a statement of one cast pays nothing for the map.
    if (this.#firstKey === undefined) {
      this.#firstKey = key
      this.#firstPlaceholder = this.bind(value)
      return this.#firstPlaceholder
    }
    this.#placeholders ??= new Map()
    let placeholder = this.#placeholders.get(key)
    if (placeholder === undefined) {
      placeholder = this.bind(value)
      this.#placeholders.set(key, placeholder)
    }
    return placeholder
  }
}
