import type { UntypedValue } from "kern-db/builder"
import { isComposite, prepareParameter, SqlQuery } from "kern-db/builder"

import type { ExpressionNode } from "../ast/nodes"
import { createNode, createNullTestNode } from "../ast/nodes"
import { getBooleanType } from "../type/boolean"
import type { AnyType, NotNull, SqlValue } from "../type/type"

import type { SqlOperand } from "./operators/comparison"
import type { BoundOperators, OperatorDefinitions } from "./operators/definitions"
import type { EqualityOperators } from "./operators/equality"
import { equalityOperators } from "./operators/equality"

declare const valueType: unique symbol
/** Type-only key for the value conversions of an expression. */
export declare const expressionMapping: unique symbol
/** Type-only key for the SQL value of an expression or scalar subquery. */
export declare const sqlValue: unique symbol

/** Expression or scalar subquery carrying its SQL value type before decoding. */
export interface SqlValueSource<T> {
  readonly [sqlValue]: T
}
declare const inputType: unique symbol
declare const untyped: unique symbol
declare const typed: unique symbol

// Symbol keys keep the internals of an expression apart from the operators of its type, whatever their names.
const expressionNode = Symbol("kern-orm.expression.node")
const expressionType = Symbol("kern-orm.expression.type")
const expressionField = Symbol("kern-orm.expression.field")

// Queries import the modules of expressions, so `toValueNode` recognizes a query by this method rather than by its class; an expression has the method too, so that recognizing either takes one lookup.
/** Key of the method of an expression and of every class of queries that returns its node as an operand of an expression, or rejects a query that cannot be one. */
export const operandNode = Symbol("kern-orm.operandNode")

/** Expression or query, which converts itself into the node of an operand of an expression, or rejects itself. */
export interface OperandSource {
  [operandNode](): ExpressionNode
}

/**
 * Expression with result type `T` and comparison input `I`, regardless of its operators or whether it has a runtime type.
 * A helper taking `AnyExpression<unknown>` accepts both typed columns and raw SQL fragments without knowing their result type.
 * Use `UntypedExpression` when the helper requires a raw fragment.
 */
export interface AnyExpression<T = unknown, I = unknown, M = unknown> {
  readonly [expressionMapping]: M
  readonly [valueType]: T
  readonly [inputType]: I
}

/** Operand accepted by the concrete expression E. */
export type ExpressionOperand<E extends AnyExpression> =
  | SqlOperand<E[typeof valueType]>
  | (E[typeof expressionMapping] extends { storage: unknown }
      ? E[typeof inputType] & ({} | null)
      : NonNullable<E[typeof inputType]>)

interface ExpressionValues<T, I, M>
  extends AnyExpression<T, I, M>, SqlValueSource<SqlValue<M, T>> {}

/** Expression of values `T` accepting compared values `I`, with `isNull`, `isNotNull`, and operators `O`, whether or not it has a type. */
type ExpressionWithOperators<T, O extends OperatorDefinitions, I, M = undefined> = ExpressionValues<
  T,
  I,
  M
> &
  Omit<BaseOperators, keyof O> &
  BoundOperators<O, T, I, M>

/**
 * Expression with a runtime type that decodes its result to `T`.
 *
 * Compared plain values are of type `I`, which differs from `T` when the type of the expression accepts other values than it returns, such as a `Date` for `timestamptz`.
 * It has `isNull`, `isNotNull`, and the operators `O` of its type, which also decodes its values, so it can be selected.
 * The AST node behind it is internal.
 */
export type Expression<
  T = unknown,
  O extends OperatorDefinitions = EqualityOperators,
  I = T,
  M = undefined,
> = ExpressionWithOperators<T, O, I, M> & TypedExpression<T, O>

/** Expression without a runtime type whose `T` records only whether its SQL value can be `NULL`. */
interface RawExpression<T> extends ExpressionWithOperators<T, EqualityOperators, UntypedValue> {
  // Only an explicitly untyped expression can bypass operand compatibility checks.
  readonly [untyped]: true

  /** Returns the same fragment with the caller's guarantee that its SQL value is never `NULL`. */
  assumeNotNull(): NonNullUntypedExpression
}

/**
 * Expression without a runtime type, such as a fragment of `sql`, with `isNull`, `isNotNull`, and the equality operators.
 * Selecting its value requires a type supplied by `sql(type)`.
 */
export type UntypedExpression = RawExpression<unknown>

/** Expression without a runtime type whose caller guarantees that its SQL value is never `NULL`. */
export type NonNullUntypedExpression = RawExpression<NotNull>

// The mark states that a type exists, so that widening an expression to `AnyExpression`, which may lack a type, loses it.
// It holds the operators of the type, so that a query of the value of an expression reads them; `any` spares comparing them where an expression of any operators is expected.
/** Expression that has a type to decode its values, which `select`, `get`, and `pluck` require, with the operators `O` of the type. */
// oxlint-disable-next-line typescript/no-explicit-any -- the operators of any type
export type TypedExpression<T = unknown, O extends OperatorDefinitions = any> = AnyExpression<T> & {
  readonly [typed]: O
}

/** Operators of expression `E`. */
export type ExpressionOperators<E extends TypedExpression> = E[typeof typed]

/** Operators of expressions of every type. */
export interface BaseOperators {
  /** Tests the expression with SQL `IS NULL`, which also holds for a row value whose fields are all `NULL`. */
  isNull(): Expression<boolean>
  /** Tests the expression with SQL `IS NOT NULL`, which requires every field of a row value to be non-null. */
  isNotNull(): Expression<boolean>
}

/**
 * Runtime class of every expression.
 *
 * An expression inherits the operators of its type from a prototype created once per type.
 */
class ExpressionObject {
  declare readonly [expressionNode]: ExpressionNode
  /** Type of the expression value: it encodes compared values and provides the operators of the type. */
  declare readonly [expressionType]: AnyType | undefined
  /** Key of the selected field that the expression refers to, or `null` for the value that a query of values selects. */
  declare readonly [expressionField]?: string | null

  isNull() {
    return toBooleanExpression(createNullTestNode(this[expressionNode], "IS NULL"))
  }

  isNotNull() {
    return toBooleanExpression(createNullTestNode(this[expressionNode], "IS NOT NULL"))
  }

  /** Returns the node of the expression as an operand of another expression. */
  [operandNode](): ExpressionNode {
    return this[expressionNode]
  }
}

// A TypeScript type does not determine a SQL type, so an expression without a type keeps the operators that SQL `=` gives.
// It is created on first use: the module of `equalityOperators` imports this one, so they do not exist while this module loads.
let untypedPrototype: ExpressionObject | undefined

/** Prototypes of expressions by their types, with the operators of the type as methods. */
const prototypes = new WeakMap<AnyType, ExpressionObject>()

function getPrototype(type: AnyType): ExpressionObject {
  let prototype = prototypes.get(type)
  if (!prototype) {
    prototype = createPrototype(type.operators)
    prototypes.set(type, prototype)
  }
  return prototype
}

function createPrototype(operators: OperatorDefinitions): ExpressionObject {
  const prototype = Object.create(ExpressionObject.prototype) as ExpressionObject
  for (const name of Object.keys(operators)) {
    const operator = operators[name]!
    Object.defineProperty(prototype, name, {
      value: function (this: AnyExpression, ...args: unknown[]) {
        return operator(this, ...args)
      },
    })
  }
  return prototype
}

function createUntypedPrototype(): ExpressionObject {
  return Object.defineProperty(createPrototype(equalityOperators), "assumeNotNull", {
    value() {
      return this
    },
  })
}

/** Returns the node behind a public expression. */
export function toNode(expression: AnyExpression): ExpressionNode {
  return (expression as unknown as ExpressionObject)[expressionNode]
}

/** Exposes a node as a public expression of type `T`, with the operators of `type`. */
export function toExpression<T>(node: ExpressionNode, type: AnyType): Expression<T>
/** Exposes a node as a raw expression. */
export function toExpression(node: ExpressionNode): UntypedExpression
/** Exposes a node with the supplied type and its operators, or as a raw expression when the type is absent. */
export function toExpression(node: ExpressionNode, type: AnyType | undefined): AnyExpression
export function toExpression(node: ExpressionNode, type?: AnyType): AnyExpression {
  const expression = Object.create(
    type ? getPrototype(type) : (untypedPrototype ??= createUntypedPrototype()),
  ) as Record<symbol, unknown>
  expression[expressionNode] = node
  expression[expressionType] = type
  return Object.freeze(expression) as unknown as AnyExpression
}

/** Exposes the node of the selected field `key` as `toExpression` does, so that a sort key or a key of a group or of `distinctOn` of the expression names the field; `key` is `null` for the value that a query of values selects, which has no name. */
export function toFieldExpression(
  node: ExpressionNode,
  type: AnyType,
  key: string | null,
): AnyExpression {
  const expression = Object.create(getPrototype(type)) as Record<symbol, unknown>
  expression[expressionNode] = node
  expression[expressionType] = type
  expression[expressionField] = key
  return Object.freeze(expression) as unknown as AnyExpression
}

/** Returns the node of `value` as a sort key or a key of a group or of `distinctOn`: that of the selected field for a reference to one, and otherwise that of an operand. */
export function toKeyNode(value: AnyExpression | OperandSource): ExpressionNode {
  const node = (value as OperandSource)[operandNode]()
  const key = (value as Partial<ExpressionObject>)[expressionField]
  return key == null ? node : createNode({ kind: "selectedField", key, expression: node })
}

/** Tells whether `expression` refers to a selected field or to the value that a query selects, as `toFieldExpression` creates it. */
export function isFieldExpression(expression: AnyExpression): boolean {
  return (expression as unknown as ExpressionObject)[expressionField] !== undefined
}

/** Tells whether `value` is an expression. */
export function isExpression(value: unknown): value is AnyExpression {
  return value instanceof ExpressionObject
}

/** Returns the type of an expression, if it has one. */
export function getType(expression: AnyExpression): AnyType | undefined {
  return (expression as unknown as ExpressionObject)[expressionType]
}

/** Exposes a Boolean node with the shared Boolean type and its operators. */
export function toBooleanExpression(node: ExpressionNode): Expression<boolean | null> {
  // The runtime type supplies the encoding, not expression nullability; result decoding preserves NULL independently.
  return toExpression(node, getBooleanType())
}

/** Tells whether `value` is an expression or a query, which has the method of `operandNode`, whether or not that method takes it as an operand. */
export function isOperandSource(value: unknown): value is OperandSource {
  return typeof value === "object" && value !== null && operandNode in value
}

/**
 * Converts an operand into a node: an expression or a query by the method of `operandNode`, or a plain value, bound as a parameter encoded with `type`.
 *
 * The method of a query takes a query of one value of a table, which lowering replaces with a scalar subquery, or with `EXISTS` for a query of `exists`, and rejects another query, such as of records; it rejects a query of SQL text too.
 */
export function toValueNode(value: unknown, type?: AnyType): ExpressionNode {
  // One lookup of the symbol recognizes an expression or a query, with the check of `isOperandSource` written out, since most values are neither and calling it takes longer.
  if (typeof value === "object" && value !== null) {
    if (operandNode in value) {
      return (value as OperandSource)[operandNode]()
    }
    if (value instanceof SqlQuery) {
      rejectSqlQueryOperand()
    }
  }
  return createNode({ kind: "param", value: prepareParameter(value, type), type })
}

// A query of SQL text is a class of the database layer, which has no method of `operandNode`, so it would otherwise become the value of a parameter.
/** Rejects a query of SQL text as an operand of an expression. */
export function rejectSqlQueryOperand(): never {
  throw new TypeError(
    "An expression takes a query of one value of a table, such as of get, an aggregate, or exists, not a query of SQL text",
  )
}

/** Converts an operand into a node as `toValueNode` does, casting a plain value to `type`, so that its parameter has the type even where nothing else in the statement determines it. */
export function toCastValueNode(value: unknown, type: AnyType): ExpressionNode {
  const node = toValueNode(value, type)
  return node.kind === "param" ? createNode({ kind: "cast", operand: node, type }) : node
}

/** Converts an operand compared with an expression of `type` into a node as `toValueNode` does, with the cast of `castComparedNode`. */
export function toComparedNode(value: unknown, type: AnyType | undefined): ExpressionNode {
  return castComparedNode(toValueNode(value, type), type)
}

// contributing/decisions/types/composite-types.md
/** Casts `node`, compared with an expression of `type`, to the type when it is a parameter and the type is composite, since PostgreSQL would type the parameter as `record`, whose text it cannot read. */
export function castComparedNode(node: ExpressionNode, type: AnyType | undefined): ExpressionNode {
  return node.kind === "param" && type !== undefined && isComposite(type)
    ? createNode({ kind: "cast", operand: node, type })
    : node
}

/** Converts an operand of the function `name` that skips `NULL`, such as the fallback of `coalesce`, into a node as `toValueNode` does, rejecting `undefined` and a plain value that `type` passes as `NULL`, which would have no value or no effect. */
export function toFunctionOperandNode(value: unknown, type: AnyType, name: string): ExpressionNode {
  const node = toValueNode(value, type)
  if (
    value === undefined ||
    (!isOperandSource(value) && node.kind === "param" && node.value === null)
  ) {
    throw new TypeError(
      value === null || value === undefined
        ? `${name} takes a value other than ${String(value)}`
        : `${name} takes a fallback that encodes to a value other than SQL NULL`,
    )
  }
  return node
}
