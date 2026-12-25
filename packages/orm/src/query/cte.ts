// Common table expressions, which `cte` makes: queries that a statement defines once in `WITH` for any number of reads.

import type { AnyDb } from "../execution/db"
import type { UsedRelation } from "../schema/relation"
import type { AnyRowSource, ColumnShape } from "../table/table"
import type { IsUnion, KeysOfEach } from "../utils/type-helpers"

import type { QueryBinding } from "./binding"
import type {
  ColumnsFromEntries,
  QueryRows,
  ReadTable,
  SourceColumns,
  SourceQueryCheck,
} from "./query-source"
import { createSingleQueryRows } from "./query-source"
import type { AnySelectQuery, BindingOf } from "./select"
import { checkSelectQuery } from "./select"
import type { StateOf } from "./state"

/** Key of the relations of the queries of `CommonTableExpression`, for types only. */
export declare const usedRelations: unique symbol

/** Key of the member that makes `CommonTableExpression` invariant in its columns, for types only. */
declare const columnsVariance: unique symbol

/** Key of the binding of the query of `CommonTableExpression`, for types only. */
declare const cteBinding: unique symbol

/** Options of `cte`. */
export interface CteOptions {
  /**
   * Whether PostgreSQL plans the query apart from the queries that read its rows:
   *
   * - `true` writes `MATERIALIZED`: it computes a row at most once, without the conditions of those queries.
   * - `false` writes `NOT MATERIALIZED`: it can make the query a part of each of those queries, with its conditions, and compute the rows again in each.
   *
   * Without the option, PostgreSQL chooses.
   */
  readonly materialized?: boolean | undefined
}

// It holds the columns rather than the state of the query, so that the declaration of a chain of such rows does not grow with each step: contributing/architecture/queries/sources.md.
/** Rows of a query for any number of reads by `from`, all of which share one definition in `WITH` of the outermost query around them; `cte` creates it. */
export class CommonTableExpression<
  // Invariance keeps TypeScript from reducing a choice between two results to the one with fewer columns.
  // The annotation is needed without `strictFunctionTypes`, where the function below is bivariant.
  in out Columns extends ColumnShape,
  T extends AnyRowSource,
  U extends UsedRelation,
  Binding extends QueryBinding,
> {
  /** Relations whose records the query selects; absent at runtime. */
  declare readonly [usedRelations]: U
  // Protected, which makes the type nominal, so that `from` rejects a spread of the rows, as it does at runtime.
  /** Columns in both directions; absent at runtime. */
  declare protected readonly [columnsVariance]: (columns: Columns) => Columns
  /** Whether the query is bound to a `Db`; absent at runtime. */
  declare readonly [cteBinding]: Binding
  readonly table: QueryRows<Columns, T>
  readonly db: AnyDb | undefined

  constructor(table: QueryRows<Columns, T>, db: AnyDb | undefined) {
    this.table = table
    this.db = db
  }
}

/** Rows of `cte` of any columns and binding. */
export type AnyCommonTableExpression = CommonTableExpression<
  // oxlint-disable-next-line typescript/no-explicit-any -- any columns, in which the class is invariant
  any,
  AnyRowSource,
  UsedRelation,
  QueryBinding
>

/** Binding of the query of `C`. */
export type CteBinding<C extends AnyCommonTableExpression> = C[typeof cteBinding]

/** Type of the values of the column `K` of the rows `C`, or of each member of a union; `never` for a member without it. */
type CteColumnType<C extends AnyCommonTableExpression, K> = C extends unknown
  ? K extends keyof C["table"]["columns"]
    ? C["table"]["columns"][K]["type"]
    : never
  : never

/** Columns of the rows `C`, which every member of a union has. */
export type CteColumns<C extends AnyCommonTableExpression> = ColumnsFromEntries<
  {
    [K in KeysOfEach<C["table"]["columns"]> & string]: [K, CteColumnType<C, K>]
  }[KeysOfEach<C["table"]["columns"]> & string]
>

/** Type that a union of results of `cte` is checked against when their columns differ, naming the reason and the keys. */
export interface NotSameColumns<Keys> {
  readonly "from takes a choice between results of cte only of the same columns": Keys
}

/** Check of the rows `C` passed to `from`: every member of a union must have the same columns. */
export type CteCheck<C extends AnyCommonTableExpression> =
  true extends IsUnion<C>
    ? [DifferentKeys<C>] extends [never]
      ? unknown
      : NotSameColumns<DifferentKeys<C>>
    : unknown

/** Keys of the columns that a member of the union `C` lacks or has with another type. */
type DifferentKeys<C extends AnyCommonTableExpression> = {
  [K in KeysOfEach<C["table"]["columns"]>]: K extends keyof C["table"]["columns"]
    ? true extends IsUnion<CteColumnType<C, K>>
      ? K
      : never
    : K
}[KeysOfEach<C["table"]["columns"]>]

/**
 * Makes the rows of `query` a common table expression, which a query can read several times, each time by `from`.
 *
 * All the reads in a query, also in the queries nested in it, share one definition in `WITH`; each query interpolated into SQL text has its own.
 * `query` returns records whose fields are values of SQL, selected explicitly, as that of `from` does.
 * It cannot read the columns of a query around it; pass such a query to `from` instead.
 */
export function cte<Q extends AnySelectQuery>(
  query: Q & SourceQueryCheck<StateOf<Q>>,
  options?: CteOptions,
): CommonTableExpression<
  SourceColumns<StateOf<Q>>,
  ReadTable<StateOf<Q>["table"]>,
  StateOf<Q>["uses"],
  BindingOf<Q>
>
export function cte(query: AnySelectQuery, options?: CteOptions): AnyCommonTableExpression {
  checkSelectQuery(query, "cte")
  return new CommonTableExpression(
    createSingleQueryRows("cte", query.node, options?.materialized) as unknown as QueryRows,
    query.db as AnyDb | undefined,
  )
}
