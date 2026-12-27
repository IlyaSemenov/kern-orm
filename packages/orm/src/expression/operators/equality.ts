import { followsSchema, isComposite } from "kern-db/builder"

import type { ExpressionNode, NestedQueryNode } from "../../ast/nodes"
import { createNode, falseNode } from "../../ast/nodes"
import type { QueryMapping, ValuesQuery, ValuesQueryValue } from "../../query/operand"
import type { StateOf } from "../../query/state"
import type { AnyType, SqlValue } from "../../type/type"
import { haveOneSqlType } from "../../type/type-name"
import type { Expression } from "../expression"
import { getType, toBooleanExpression, toCastValueNode, toNode, toValueNode } from "../expression"

import type { BooleanResult, ComparisonSignature, Operand, SqlOperandValue } from "./comparison"
import { compare } from "./comparison"
import type { OperatorDefinitions } from "./definitions"
import type { GenericOperator, GenericOperatorImplementation, OperatorSignature } from "./generic"
import { defineGenericOperator } from "./generic"

/** Runtime mark of the operators of `equalityOperators`, which tell that a type has SQL `=`. */
const equalityBrand = Symbol("kern-orm.equality")

/** Generic operator of `equalityOperators`, which gives the type it is added to SQL `=`. */
export interface EqualityOperator<
  S extends OperatorSignature,
  Name extends string = string,
> extends GenericOperator<S> {
  readonly [equalityBrand]: Name
}

// Queries import the modules of expressions, so `in` recognizes a query by this method rather than by its class.
/** Key of the method of a query of a table that returns its node as the values of `in`, or rejects a query of records. */
export const valuesQueryNode = Symbol("kern-orm.valuesQueryNode")

/** Query that converts itself into the node of the values of `in`, or rejects itself. */
interface ValuesQuerySource {
  [valuesQueryNode](): NestedQueryNode
}

// One signature of a union rather than overloads, which make the error of a wrong list name the overload of a query when it comes last, and make a filter of a list cost more when it comes first.
/** Signature of `in`: membership in a list of operands of the expression type, or in the values of a query, such as of `pluck`; an empty list or query yields `FALSE`. */
export interface InSignature extends OperatorSignature {
  readonly method: <
    const L extends
      | readonly Operand<this["T"], this["I"], this["mapping"]>[]
      | ValuesQuery<this["T"] | null>,
  >(
    list: L,
  ) => Expression<
    L extends readonly unknown[]
      ? L extends readonly []
        ? boolean
        : BooleanResult<this["sqlValue"] | SqlOperandValue<L[number], this["mapping"]>>
      : BooleanResult<
          | this["sqlValue"]
          | (L extends ValuesQuery
              ? SqlValue<QueryMapping<StateOf<L>>, ValuesQueryValue<L>>
              : never)
        >
  >
}

/** Operators of `equalityOperators`. */
export type EqualityOperators = {
  eq: EqualityOperator<ComparisonSignature, "eq">
  ne: EqualityOperator<ComparisonSignature, "ne">
  in: EqualityOperator<InSignature, "in">
}

/** Tells whether operators `O` include an operator of `equalityOperators`, so that their type has SQL `=`. */
export type HasEquality<O> = true extends {
  [K in keyof O]: O[K] extends { readonly [equalityBrand]: string } ? true : false
}[keyof O]
  ? true
  : false

/**
 * Operators of SQL equality: `eq`, `ne`, and `in`; `orderingOperators` include them.
 *
 * A type has SQL `=` only with these operators, so that an array of it has them too; another operator named `eq` does not give it `=`.
 */
export const equalityOperators: EqualityOperators = {
  eq: defineEqualityOperator<ComparisonSignature, "eq">("eq", (self, value) =>
    compare(self, "=", value),
  ),
  ne: defineEqualityOperator<ComparisonSignature, "ne">("ne", (self, value) =>
    compare(self, "<>", value),
  ),
  in: defineEqualityOperator<InSignature, "in">("in", (self, list) => {
    if (!Array.isArray(list)) {
      return toBooleanExpression(
        createNode({ kind: "inQuery", operand: toNode(self), query: toValuesQueryNode(list) }),
      )
    }
    if (list.length === 0) {
      return toBooleanExpression(falseNode)
    }
    const type = getType(self)
    // The type is checked once for the list, which may be long.
    const castsValues = type !== undefined && isComposite(type)
    const nodes: ExpressionNode[] = []
    for (const item of list) {
      nodes.push(castsValues ? toCastValueNode(item, type) : toValueNode(item, type))
    }
    return toBooleanExpression(createNode({ kind: "in", operand: toNode(self), list: nodes }))
  }),
}

/** Converts a query of values of a table, such as of `pluck`, into the node of the values of `in`, and rejects any other value. */
function toValuesQueryNode(value: unknown): NestedQueryNode {
  if (typeof value === "object" && value !== null && valuesQueryNode in value) {
    return (value as ValuesQuerySource)[valuesQueryNode]()
  }
  throw new TypeError("in takes an array or a query of values of a table, such as of pluck")
}

/** Tells whether a type has SQL `=`, given by an operator of `equalityOperators`. */
export function hasEquality(type: AnyType): boolean {
  const operators: OperatorDefinitions = type.operators
  for (const name in operators) {
    if (equalityBrand in operators[name]!) {
      return true
    }
  }
  return false
}

/**
 * Families of different SQL types, by their cast types, whose values PostgreSQL compares with `=` of one B-tree operator family, so that an index of either column serves the comparison.
 *
 * `varchar` has no `=` of its own and compares as `text`.
 */
const equalityFamilies: ReadonlyMap<string, string> = /* @__PURE__ */ new Map([
  ["smallint", "integer"],
  ["integer", "integer"],
  ["bigint", "integer"],
  ["text", "text"],
  ["varchar", "text"],
])

/**
 * Tells whether SQL `=` compares the values of two types as they are: both have SQL `=`, and they are one SQL type or of one family of `equalityFamilies`.
 *
 * Equal TypeScript types are not enough, such as of `uuid` and `text`, which PostgreSQL does not compare.
 */
export function isEqualityCompatible(left: AnyType, right: AnyType): boolean {
  if (!hasEquality(left) || !hasEquality(right)) {
    return false
  }
  if (haveOneSqlType(left, right)) {
    return true
  }
  // The families are of built-in types, and an enum may have the name of one.
  if (followsSchema(left) || followsSchema(right)) {
    return false
  }
  const family = equalityFamilies.get(left.castType)
  return family !== undefined && family === equalityFamilies.get(right.castType)
}

function defineEqualityOperator<S extends OperatorSignature, Name extends string>(
  name: Name,
  implementation: GenericOperatorImplementation<S>,
): EqualityOperator<S, Name> {
  return Object.assign(defineGenericOperator(implementation), { [equalityBrand]: name })
}
