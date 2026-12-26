// Aggregate queries: the value of an aggregate function over the rows of a query as its only value, which lowering recognizes by the projection of the aggregate.

import { defineType as defineDbType } from "kern-db"

import type {
  AggregateNode,
  ExpressionNode,
  OrderNode,
  RawSqlNode,
  ScalarProjection,
} from "../ast/nodes"
import { createNode, noOrder } from "../ast/nodes"
import type { OperatorDefinitions } from "../expression/operators/definitions"
import { orderingOperators } from "../expression/operators/ordering"
import type { AnyType, TypeInput, TypeOperators } from "../type/type"
import { createType, defineType } from "../type/type"

import { isExistsQuery } from "./exists"
import type { QueryNode, SelectedNode } from "./node"
import type { QueryValueType } from "./state"

// PostgreSQL counts in `bigint`, and a number holds every count up to `Number.MAX_SAFE_INTEGER` exactly.
/** Type of a count: a `bigint` of PostgreSQL decoded as a number, rejecting a count that a number cannot hold exactly. */
export const countType = /* @__PURE__ */ defineType({ sqlType: "bigint" })
  .transform({
    decode: text => decodeInSafeRange(text, "Count"),
    encode: (value: number) => String(value),
  })
  .withOperators(orderingOperators)

/** Type of the value of a query of a count. */
export interface CountValueType extends QueryValueType {
  readonly input: TypeInput<typeof countType>
  readonly operators: TypeOperators<typeof countType>
}

/** Types of sums with a checked range, cached by the type of the argument. */
const sumTypes = /* @__PURE__ */ new WeakMap<AnyType, AnyType>()

/** Types of averages of `smallint` and `integer` values, cached by the type of the argument. */
const averageTypes = /* @__PURE__ */ new WeakMap<AnyType, AnyType>()

/** Types of averages of `smallint` and `integer` values, by which `sum` tells them from other `numeric` values, whose sums it does not check. */
const averagesOfIntegers = /* @__PURE__ */ new WeakSet<AnyType>()

/** Tells whether `type` is that of an average of `smallint` or `integer` values whose sum checks its range, which a type with a read expression does not. */
export function hasCheckedSumOfAverages(type: AnyType): boolean {
  return type.read === undefined && averagesOfIntegers.has(type)
}

/** Copies `type` with the given operators, keeping the check of the range of its sum. */
export function replaceOperators(type: AnyType, operators: OperatorDefinitions): AnyType {
  const replaced = createType(type, operators)
  if (averagesOfIntegers.has(type)) {
    averagesOfIntegers.add(replaced)
  }
  return replaced
}

const noFallbacks: readonly ExpressionNode[] = /* @__PURE__ */ Object.freeze([])

/** Aggregate methods of a query that take a column or an expression. */
export type AggregateMethod =
  | "count"
  | "countDistinct"
  | "min"
  | "max"
  | "sum"
  | "avg"
  | "every"
  | "some"
  | "stringAgg"

/** Projection of an aggregate over the rows of a query, the only projection of a query made by an aggregate method, such as `count` or `max`. */
export interface AggregateProjection extends ScalarProjection {
  /**
   * Call of the aggregate function, without an order.
   *
   * Its first argument is the value of each row, or `*` of `count(*)`; the others are parameters that do not depend on the row, such as the delimiter of `string_agg`.
   */
  readonly expression: AggregateNode
  /** Whether the aggregate takes the rows in the order of the query, as `string_agg` does; lowering adds the order to its call. */
  readonly ordered: boolean
  /** Values that replace `NULL` of the aggregate in their order, added by `coalesce`. */
  readonly fallbacks: readonly ExpressionNode[]
}

/** SQL function of an aggregate method and the type of its value. */
interface AggregateDefinition {
  readonly name: string
  readonly distinct: boolean
  readonly ordered: boolean
  /** Result type, fixed for counts or derived from the argument for other aggregates. */
  readonly type: AnyType | ((argument: AnyType) => AnyType)
}

// PostgreSQL writes the values of `min`, `max`, `sum`, `bool_and`, `bool_or`, and `string_agg` as it writes the values of their argument, also where their SQL type differs, such as the `bigint` sum of `integer` values or the `text` maximum of `varchar` values, so the type of the argument decodes them.
/** Definitions of the aggregate methods that take a column or an expression. */
const aggregateDefinitions: Readonly<Record<AggregateMethod, AggregateDefinition>> =
  /* @__PURE__ */ Object.freeze({
    count: { name: "count", distinct: false, ordered: false, type: countType },
    countDistinct: { name: "count", distinct: true, ordered: false, type: countType },
    min: { name: "min", distinct: false, ordered: false, type: toArgumentType },
    max: { name: "max", distinct: false, ordered: false, type: toArgumentType },
    sum: { name: "sum", distinct: false, ordered: false, type: toSumType },
    avg: { name: "avg", distinct: false, ordered: false, type: toAverageType },
    every: { name: "bool_and", distinct: false, ordered: false, type: toArgumentType },
    some: { name: "bool_or", distinct: false, ordered: false, type: toArgumentType },
    stringAgg: { name: "string_agg", distinct: false, ordered: true, type: toArgumentType },
  })

/** Argument `*` of `count(*)`. */
const allRowsNode = /* @__PURE__ */ createNode<RawSqlNode>({
  kind: "raw",
  fragments: ["*"],
  values: [],
  scalar: true,
})

/** Projection of `count(*)`, which `count` without an argument selects; its value does not depend on the values or the order of the rows. */
export const countProjection: AggregateProjection = /* @__PURE__ */ Object.freeze({
  key: "count",
  expression: /* @__PURE__ */ createNode({
    kind: "aggregate",
    name: "count",
    distinct: false,
    arguments: [allRowsNode],
    orderBy: noOrder,
    filter: undefined,
  }),
  type: countType,
  ordered: false,
  fallbacks: noFallbacks,
})

/**
 * Creates the projection of the aggregate of `method` over the values of `argument`, a column or an expression of each row.
 *
 * `delimiter` is the delimiter of `stringAgg`, sent as a parameter.
 */
export function projectAggregate(
  method: AggregateMethod,
  argument: ExpressionNode,
  argumentType: AnyType | undefined,
  delimiter?: string,
): AggregateProjection {
  return Object.freeze({
    key: method,
    expression: createAggregateCall(method, argument, delimiter),
    type: toAggregateType(method, argumentType),
    ordered: aggregateDefinitions[method].ordered,
    fallbacks: noFallbacks,
  })
}

/**
 * Creates the call of the aggregate function of `method` over the values of `argument`.
 *
 * `delimiter` is the delimiter of `stringAgg`, sent as a parameter, `orderBy` the order of the rows that the function takes, and `filter` their condition.
 */
export function createAggregateCall(
  method: AggregateMethod,
  argument: ExpressionNode,
  delimiter?: string,
  orderBy: readonly OrderNode[] = noOrder,
  filter?: ExpressionNode,
): AggregateNode {
  const definition = aggregateDefinitions[method]
  const args: ExpressionNode[] = [argument]
  if (delimiter !== undefined) {
    args.push(createNode({ kind: "param", value: delimiter, type: undefined }))
  }
  return createNode({
    kind: "aggregate",
    name: definition.name,
    distinct: definition.distinct,
    arguments: args,
    orderBy,
    filter,
  })
}

/** Creates the call of `count(*)` over the rows that `filter` takes. */
export function createCountCall(filter: ExpressionNode): AggregateNode {
  return createNode({
    kind: "aggregate",
    name: "count",
    distinct: false,
    arguments: [allRowsNode],
    orderBy: noOrder,
    filter,
  })
}

/**
 * Returns the type that decodes the result of the aggregate.
 * Counts have a fixed type and accept a raw argument.
 * Other aggregates require an argument with a type that can decode their result, so `avg` rejects a `bigint` argument.
 */
export function toAggregateType(method: AggregateMethod, argument: AnyType | undefined): AnyType {
  const type = aggregateDefinitions[method].type
  if (typeof type !== "function") {
    return type
  }
  if (!argument) {
    throw new TypeError(
      `The expression of ${method} has no type to decode its values; build a sql fragment with a type, such as sql(t.integer)`,
    )
  }
  return type(argument)
}

/** Creates the projection of the aggregate of `field` whose `NULL` `fallback` replaces after its earlier fallbacks. */
export function addFallback(
  field: AggregateProjection,
  fallback: ExpressionNode,
): AggregateProjection {
  const fallbacks = field.fallbacks.slice()
  fallbacks.push(fallback)
  return Object.freeze({
    key: field.key,
    expression: field.expression,
    type: field.type,
    ordered: field.ordered,
    fallbacks,
  })
}

/** Tells whether `node` is an aggregate query, whose value is the aggregate over the rows that its filters, limit, and offset choose. */
export function isAggregateQuery(node: QueryNode): boolean {
  return node.value && isAggregateProjection(node.projections[0]!)
}

// The result plan of packed rows holds a conversion, whereas a field of a value has only the type that decodes it.
/** Tells whether `node`, a nested query, is selected as its value rather than as packed rows: an aggregate query as a scalar subquery of its statement, and a query of `exists` as `EXISTS` of its rows, unless `map` or `transform` converts its value. */
export function isSelectedAsValue(node: QueryNode): boolean {
  return node.conversion === undefined && (isAggregateQuery(node) || isExistsQuery(node))
}

/** Tells whether a selected field is the projection of an aggregate, which only the aggregate methods select. */
export function isAggregateProjection(field: SelectedNode): field is AggregateProjection {
  return "ordered" in field
}

function toArgumentType(argument: AnyType): AnyType {
  return argument
}

// PostgreSQL sums `smallint` and `integer` values as a `bigint`, and their averages as a `numeric`, which they decode without an error outside the safe integer range.
/**
 * Returns the type of the sum of the values of type `argument`.
 *
 * For `smallint` and `integer` values, it is a `bigint`, and for their averages a `numeric`, with the conversions and the operators of `argument` and a range checked by `decodeInSafeRange`.
 * For other values, it is `argument` itself.
 *
 * It rejects a type of `smallint` or `integer` values with a read expression, since the type decodes the result of the expression rather than the text of the sum, which the check reads.
 * The sum of the averages of such a type is not checked.
 */
function toSumType(argument: AnyType): AnyType {
  const averages = hasCheckedSumOfAverages(argument)
  if (!averages && !isSmallIntegerType(argument)) {
    return argument
  }
  if (argument.read !== undefined) {
    throw new TypeError(
      `sum of ${argument.castType} values of a type with a read expression cannot reject a sum outside the safe integer range of numbers, since the type decodes the result of the expression; sum a sql fragment of the column with a type of the bigint sum`,
    )
  }
  let type = sumTypes.get(argument)
  if (type === undefined) {
    type = replaceSqlType(argument, averages ? "numeric" : "bigint", toSumDecoder(argument.decode))
    sumTypes.set(argument, type)
  }
  return type
}

/** Decoders of the sums that check their range, by the decoders of the arguments, since `unionAll` compares decoders by identity. */
const sumDecoders = /* @__PURE__ */ new WeakMap<AnyType["decode"], AnyType["decode"]>()

/** Returns the decoder of a sum of the values that `decode` decodes, which checks the range of the sum. */
function toSumDecoder(decode: AnyType["decode"]): AnyType["decode"] {
  let decoder = sumDecoders.get(decode)
  if (decoder === undefined) {
    // The check reads the text before `decode`, so that a type derived with `transform` keeps its values.
    decoder = text => {
      decodeInSafeRange(text, "Sum")
      return decode(text)
    }
    sumDecoders.set(decode, decoder)
  }
  return decoder
}

// PostgreSQL averages `smallint`, `integer`, and `bigint` values as a `numeric`, which can have a fractional part that a type of `bigint` values cannot represent.
/**
 * Returns the type of the average of the values of type `argument`.
 *
 * For `smallint` and `integer` values, it is a `numeric` with the conversions and the operators of `argument`, so that an aggregate of averages takes them for fractional values.
 * For other values, it is `argument` itself.
 *
 * It rejects a type whose cast type is `bigint`.
 */
function toAverageType(argument: AnyType): AnyType {
  if (argument.castType === "bigint") {
    throw new TypeError(
      "avg of bigint values requires a type that can represent fractional values; average a sql fragment of the column with t.doublePrecision or t.numeric",
    )
  }
  if (!isSmallIntegerType(argument)) {
    return argument
  }
  let type = averageTypes.get(argument)
  if (type === undefined) {
    type = replaceSqlType(argument, "numeric", argument.decode)
    averageTypes.set(argument, type)
    averagesOfIntegers.add(type)
  }
  return type
}

/** Tells whether the cast type of `type` is `smallint` or `integer`, whose sum and average PostgreSQL gives in another type. */
function isSmallIntegerType({ castType }: AnyType): boolean {
  return castType === "smallint" || castType === "integer"
}

/** Copies `type` with another PostgreSQL type and decoder, keeping its read expression, encoding, nullability, conversions of `transformWithNull`, and operators. */
function replaceSqlType(type: AnyType, sqlType: string, decode: AnyType["decode"]): AnyType {
  return createType(
    {
      ...defineDbType({ sqlType, read: type.read }),
      encode: type.encode,
      decode,
      isNullable: type.isNullable,
      parameterMapping: type.parameterMapping,
      decodeNull: type.decodeNull,
    },
    type.operators,
  )
}

/**
 * Decodes `text` of a number of PostgreSQL as a number, and rejects it when the rounded number is outside the safe integer range, where a number does not hold every integer exactly.
 *
 * `subject` names the value in the error, such as `Sum`.
 */
function decodeInSafeRange(text: string, subject: string): number {
  const number = Number(text)
  if (Math.abs(number) > Number.MAX_SAFE_INTEGER) {
    throw new RangeError(`${subject} ${text} is outside the safe integer range of numbers`)
  }
  return number
}
