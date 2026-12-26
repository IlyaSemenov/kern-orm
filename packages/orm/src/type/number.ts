// Text operators import the `integer` type from this module rather than from `builtins/numeric.ts`, which creates it on load: inside the import cycle with expressions, that would run before `orderingOperators` and `defineType` are initialized.

import type { DerivableType } from "kern-db"
import * as dbTypes from "kern-db/types"

import { arithmeticOperators, exactArithmeticOperators } from "../expression/operators/arithmetic"
import { orderingOperators } from "../expression/operators/ordering"

import type { ExactNumberTypeOperators, NumberTypeOperators } from "./operators"
import type { Type } from "./type"
import { defineType } from "./type"

/** Defines a type from a type of kern-db of floating-point numbers with the built-in ordering and arithmetic operators. */
export function defineNumberType(
  dbType: DerivableType<number>,
): Type<number, number, NumberTypeOperators> {
  return defineType(dbType).withOperators(orderingOperators).withOperators(arithmeticOperators)
}

/** Defines a type from a type of kern-db of integers or of exact numbers with the built-in ordering and arithmetic operators, including `mod`. */
export function defineExactNumberType<
  Output extends number | bigint | string,
  Input,
  Parameters extends unknown[] | undefined,
>(
  dbType: DerivableType<Output, Input, Parameters>,
): Type<Output, Input, ExactNumberTypeOperators, Parameters> {
  return defineType(dbType).withOperators(orderingOperators).withOperators(exactArithmeticOperators)
}

let integerType: Type<number, number, ExactNumberTypeOperators> | undefined

/** Returns the shared `integer` type used by built-in expressions and columns. */
export function getIntegerType(): Type<number, number, ExactNumberTypeOperators> {
  integerType ??= defineExactNumberType(dbTypes.integer)
  return integerType
}
