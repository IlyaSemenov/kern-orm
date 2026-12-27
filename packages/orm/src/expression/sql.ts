import { identifier as createIdentifier, unsafeSql as createUnsafeSql } from "kern-db"
import type { SqlFragment } from "kern-db/builder"
import { assertUntypedValue, isSqlFragment, SqlQuery } from "kern-db/builder"

import type { ExpressionNode, RawSqlNode } from "../ast/nodes"
import { createNode } from "../ast/nodes"
import { AliasedSource } from "../query/aliased-source"
import { TransformedQuery } from "../query/conversion"
import { MutationQuery } from "../query/mutation"
import { isTableQuery } from "../query/node"
import type { ScalarQuery, ScalarQueryValue } from "../query/operand"
import { RecordQuery } from "../query/record"
import { SelectQuery } from "../query/select"
import type { ExpressionInput } from "../query/selection"
import { SequenceReference } from "../schema/sequence"
import type { AnyType, DecodedValue, NotNull, Type, WithSqlNullability } from "../type/type"
import { describeRejectedDbType, isType } from "../type/type"

import type {
  AnyExpression,
  Expression,
  ExpressionOperand,
  ExpressionOperators,
  SqlValueSource,
  TypedExpression,
  UntypedExpression,
} from "./expression"
import {
  getType,
  isExpression,
  isOperandSource,
  toCastValueNode,
  toComparedNode,
  toExpression,
  toValueNode,
} from "./expression"
import type { OperandMapping, OperandValue, SqlOperandValue } from "./operators/comparison"
import type { OperatorDefinitions } from "./operators/definitions"

/**
 * Expression, such as a fragment of `sql` or a reference to a column, or SQL fragment of `kern-orm/db`: the type of a part of SQL that a function takes to interpolate it into `sql`.
 *
 * To pass another value that a template interpolates as SQL, such as a table of a `Db` or a table of `aliasOf`, pass a fragment of `sql` that interpolates it, such as `` sql`${db.form}` ``.
 */
export type SqlPart = AnyExpression | SqlFragment

/** Tagged template building a SQL fragment of values `T` that accepts compared values `I`. */
export type SqlTemplate<T, O extends OperatorDefinitions, I = T, M = undefined> = (
  strings: TemplateStringsArray,
  ...values: unknown[]
) => Expression<T, O, I, M>

/**
 * Builds a SQL fragment.
 *
 * Interpolated expressions such as column references stay structured, a SQL fragment of `kern-orm/db` stays SQL, and other values become query parameters.
 * A query of a table without clauses, such as `db.form`, becomes the name of the table, and a sequence of a schema, such as `db.formNumberSeq`, the name of the sequence.
 * A table of `aliasOf` becomes the name of the table followed by `AS` and the alias, and rows of `rowsOf` become their name alone.
 * Another query of a table becomes a subquery in parentheses, and a query of one value, such as of an aggregate or of `exists`, its value, as in a condition.
 * A parameter takes a string, a number, a bigint, a Boolean, `null` for `NULL`, a `Date`, or a `Uint8Array`: pass any other value, such as JSON or an array, with `param` and its type.
 * Use a raw fragment in a condition, an assignment, or another expression.
 * It has `isNull`, `isNotNull`, and the operators of `equalityOperators`.
 * Call `assumeNotNull()` when the fragment always returns a value other than `NULL`.
 * To select its value, wrap it in a fragment of `sql(type)`.
 */
export function sql(strings: TemplateStringsArray, ...values: unknown[]): UntypedExpression
/**
 * Creates a template building SQL fragments of `type`.
 *
 * The fragments have the operators of the type and encode compared values with it; the type adds no SQL cast.
 */
export function sql<Output, Input, O extends OperatorDefinitions, M = undefined>(
  // oxlint-disable-next-line typescript/no-explicit-any -- type parameters do not matter here
  type: Type<Output, Input, O, any, M>,
): SqlTemplate<Output, O, Input, M>
export function sql(first: TemplateStringsArray | AnyType, ...values: unknown[]): unknown {
  if (isTemplateStrings(first)) {
    return createFragment(first, values, undefined)
  }
  if (!isType(first)) {
    throw new TypeError(
      `sql() accepts a type of kern-orm, not ${describeRejectedDbType(first) ?? "a column"}`,
    )
  }
  return (strings: TemplateStringsArray, ...values: unknown[]) =>
    createFragment(strings, values, first)
}

const listSeparator = /* @__PURE__ */ createNode<RawSqlNode>({
  kind: "raw",
  fragments: [", "],
  values: [],
})

/**
 * Joins `items` into one SQL fragment, such as the rows of a multi-row `VALUES` or the items of an `IN` list known only at runtime.
 *
 * It separates them by `separator`, an expression, such as a fragment of `sql`, or a SQL fragment of `kern-orm/db`, or by `, ` without one.
 *
 * An item is what the template of `sql` interpolates, such as an expression, a SQL fragment, or a value, which becomes a parameter.
 * It rejects an empty array, since PostgreSQL rejects an empty list in most places of a list, such as `VALUES` and `IN`.
 */
export function joinSql(items: readonly unknown[], separator?: SqlPart): UntypedExpression {
  if (!Array.isArray(items)) {
    throw new TypeError("joinSql() takes an array of expressions, fragments, and values")
  }
  if (items.length === 0) {
    throw new TypeError("joinSql() takes at least one item")
  }
  let separatorNode: ExpressionNode = listSeparator
  if (separator !== undefined) {
    if (!isExpression(separator) && !isSqlFragment(separator)) {
      throw new TypeError(
        "joinSql() takes a separator as an expression or a fragment, such as sql` AND `",
      )
    }
    separatorNode = toInterpolatedNode(separator)
  }
  // The text and the values of the separator and of each fragment of `sql` are copied into one node, so that the statement does not nest a node per item.
  const fragments = [""]
  const values: ExpressionNode[] = []
  for (let index = 0; index < items.length; index++) {
    if (index > 0) {
      appendNode(fragments, values, separatorNode)
    }
    appendNode(fragments, values, toInterpolatedNode(items[index]))
  }
  return toExpression(createNode({ kind: "raw", fragments, values }))
}

/** Appends an interpolated `node` to the text and the values of a raw node being built, copying those of a raw node, which an interpolation leaves without parentheses. */
function appendNode(fragments: string[], values: ExpressionNode[], node: ExpressionNode): void {
  if (node.kind !== "raw") {
    values.push(node)
    fragments.push("")
    return
  }
  fragments[fragments.length - 1] += node.fragments[0]!
  for (let index = 0; index < node.values.length; index++) {
    values.push(node.values[index]!)
    fragments.push(node.fragments[index + 1]!)
  }
}

/**
 * Creates a SQL fragment of a quoted name, such as of a table or a column known only at runtime, for the templates of `sql`, and of `$query` and `$script` of a `Db`; `query` and `script` of a `Database` take `identifier` of `kern-orm/db`.
 *
 * Several names make a qualified name, such as `identifier(schema, table)` for `"schema"."table"`.
 * The fragment has no parameters, so `$script` takes it.
 * The name is not qualified by the PostgreSQL schema of the statement.
 */
export function identifier(...names: [string, ...string[]]): UntypedExpression {
  return toExpression(createNode({ kind: "fragment", fragment: createIdentifier(...names) }))
}

/**
 * Creates an expression of SQL `text` as it is, without quoting or checking it, such as of a type with its modifiers or of a comment that code computes.
 *
 * The templates of `sql`, and of `$query` and `$script` of a `Db`, take it; `query` and `script` of a `Database` take `unsafeSql` of `kern-orm/db`.
 *
 * Never pass it input of a user, or text that contains such input: it runs as SQL.
 * Interpolate a value as a parameter, a name with `identifier`, and a keyword chosen among a few as a fragment of `sql`, such as `` descending ? sql`DESC` : sql`ASC` ``, whenever one fits.
 */
export function unsafeSql(text: string): UntypedExpression {
  return toExpression(createNode({ kind: "fragment", fragment: createUnsafeSql(text) }))
}

/** Expression that `param` gives for an expression `E` and a plain value `V`: it has the type of `E`, and can be `NULL` only when that type can encode `V` as `NULL`. */
type PlainParameterExpression<
  E extends AnyExpression,
  V,
  M = OperandMapping<E>,
  S = SqlOperandValue<V, M>,
  T = DecodedValue<M, OperandValue<E>, S>,
> = E extends TypedExpression
  ? Expression<T, ExpressionOperators<E>, ExpressionInput<E>, WithSqlNullability<M, S>>
  : M extends { sqlValue: unknown }
    ? AnyExpression<T, ExpressionInput<E>, WithSqlNullability<M, S>> &
        SqlValueSource<WithSqlNullability<M, S>["sqlValue"]>
    : E

// A query remains a SQL operand when wrapped by param, including when neither type has a mapping.
type QueryParameterExpression<
  E,
  Q extends ScalarQuery,
  S = SqlOperandValue<Q>,
> = SqlValueSource<S> &
  (OperandMapping<E> extends { nonNull: infer V; null: infer N }
    ? AnyExpression<
        V | (null extends S ? N : never),
        unknown,
        WithSqlNullability<OperandMapping<E>, S>
      >
    : OperandMapping<Q> extends { storage: unknown }
      ? AnyExpression<Exclude<OperandValue<E>, null> | (null extends S ? null : never)>
      : AnyExpression<ScalarQueryValue<Q> | (null extends S ? null : never)>)

/**
 * Creates an expression of a query parameter encoded with a type, for a value interpolated into `sql` or compared on its own.
 *
 * With a type, the parameter is cast to it, such as `$1::integer`, so that PostgreSQL applies the operators of the type even where nothing else in the statement determines it.
 * The cast omits type parameters, such as `$1::numeric` for `numeric(10,2)`, so that their precision, scale, or length do not constrain the value.
 *
 * With an expression, such as `param(self, other)` in an operator definition, the type of the expression encodes the value, and the parameter is not cast, unless the type is composite: PostgreSQL types it by the expression it is used with.
 * `value` may then also be an expression, such as an operand of a generic operator, which is returned as it is, with its own type and nullability.
 * A query of one value becomes an expression with the runtime type of the first argument and the nullability of the query.
 * The parameter of a plain value can be `NULL` only when the type of the expression can encode that value as `NULL`, whatever the nullability of the expression.
 * With a raw first argument, a plain value or query gives a raw expression typed as possibly `NULL`, even if you called `assumeNotNull()` on the first argument.
 */
export function param<Output, Input, O extends OperatorDefinitions, M = undefined>(
  // oxlint-disable-next-line typescript/no-explicit-any -- type parameters do not matter here
  type: Type<Output, Input, O, any, M>,
  value: NoInfer<Input>,
): Expression<Output, O, Input, M>
// `E` itself is the result when its type has no conversions of `NULL` and it is not nullable.
// `NoInfer` keeps the result out of inference, which would instantiate it again in operator definitions.
export function param<E extends AnyExpression, V extends ExpressionOperand<E>>(
  type: E,
  value: V,
): V extends AnyExpression
  ? V
  : NoInfer<
      E extends UntypedExpression
        ? UntypedExpression
        : V extends ScalarQuery
          ? QueryParameterExpression<E, V>
          : E extends AnyExpression<NotNull, unknown, undefined>
            ? E
            : PlainParameterExpression<E, V>
    >
export function param(type: AnyType | AnyExpression, value: unknown): AnyExpression {
  if (!isType(type) && !isExpression(type)) {
    throw new TypeError(
      `param() accepts a type of kern-orm or an expression, not ${describeRejectedDbType(type) ?? "a column"}`,
    )
  }
  if (isExpression(type)) {
    if (isExpression(value)) {
      return value
    }
    const valueType = getType(type)
    return toExpression(toComparedNode(value, valueType), valueType)
  }
  return toExpression(toCastValueNode(value, type), type)
}

function isTemplateStrings(value: TemplateStringsArray | AnyType): value is TemplateStringsArray {
  return Array.isArray(value)
}

function createFragment(
  strings: TemplateStringsArray,
  values: unknown[],
  type: AnyType | undefined,
): AnyExpression {
  return toExpression(toRawSqlNode(strings, values), type)
}

/**
 * Creates the node of the SQL of a template, whose interpolations stay structured nodes.
 *
 * An interpolated expression keeps its node, and a query of a table without clauses and a sequence of a schema become the name of the table or the sequence, qualified by the PostgreSQL schema of its declaration, or else of the statement.
 * A table of `aliasOf` becomes the name of its table with its alias, and rows of `rowsOf` their name alone.
 * Another query of a table becomes a query in an expression, which lowering replaces with its SQL.
 * A SQL fragment of the database layer becomes a node that the layer renders.
 * Other values become query parameters.
 * It rejects the other queries, and a value that a parameter does not take without a type, such as an object or an array.
 */
export function toRawSqlNode(
  strings: TemplateStringsArray,
  values: readonly unknown[],
): RawSqlNode {
  const nodes: ExpressionNode[] = []
  for (let index = 0; index < values.length; index++) {
    nodes.push(toInterpolatedNode(values[index]))
  }
  return createNode({ kind: "raw", fragments: [...strings], values: nodes })
}

/** Returns the node of a value interpolated into SQL, as `toRawSqlNode` takes it. */
function toInterpolatedNode(value: unknown): ExpressionNode {
  if (value instanceof SelectQuery) {
    const { node } = value
    // SQL reads the rows without their conversion.
    if (node.conversion !== undefined) {
      throw new TypeError(
        "sql takes a query of a table, such as db.form or a query of its records, not a query of map or transform",
      )
    }
    // SQL text also takes a query of records or of rows `many`, which `operandNode` rejects, so the node is created here.
    return isTableQuery(node)
      ? createNode({ kind: "name", object: value.table, db: value.db, regclass: false })
      : createNode({ kind: "nestedQuery", query: node, db: value.db })
  }
  if (
    value instanceof RecordQuery ||
    value instanceof MutationQuery ||
    value instanceof SqlQuery ||
    value instanceof TransformedQuery
  ) {
    throw new TypeError(
      "sql takes a query of a table, such as db.form or a query of its records, not a query of $select, a mutation, a query of SQL text, or a query of map or transform",
    )
  }
  if (value instanceof AliasedSource) {
    return AliasedSource.getNode(value)
  }
  if (value instanceof SequenceReference) {
    return createNode({ kind: "name", object: value.sequence, db: value.db, regclass: false })
  }
  if (isSqlFragment(value)) {
    return createNode({ kind: "fragment", fragment: value })
  }
  // A value of a parameter is checked here rather than when the statement compiles, so that the error points at the template.
  if (!isOperandSource(value)) {
    assertUntypedValue(value)
  }
  return toValueNode(value)
}
