import * as dbTypes from "kern-db/types"

import type { OperatorDefinitions } from "../../expression/operators/definitions"
import type { HasEquality } from "../../expression/operators/equality"
import { equalityOperators, hasEquality } from "../../expression/operators/equality"
import type { ArrayTypeOperators, ArrayWithoutEqualityTypeOperators } from "../operators"
import type { Type } from "../type"
import { defineType } from "../type"

/**
 * Creates a one-dimensional array type of `element` values.
 *
 * A `NULL` element decodes to `null`, or to the value that the `element` type decodes `NULL` to; a nullable `element` type, such as `array(text.nullable())`, types such elements.
 * Elements are separated by commas, as in arrays of all built-in types; a custom type with another delimiter, such as `box`, is not supported.
 * An array has `eq`, `ne`, and `in` when its element type has SQL `=`.
 */
export function array<Output, Input, O extends OperatorDefinitions, M>(
  // oxlint-disable-next-line typescript/no-explicit-any -- element parameters do not apply to arrays
  element: Type<Output, Input, O, any, M>,
): Type<
  Output[],
  Input[],
  HasEquality<O> extends true ? ArrayTypeOperators : ArrayWithoutEqualityTypeOperators
> {
  const type = defineType(dbTypes.array(element))
  // PostgreSQL compares arrays by their elements, so an array has `=` only when its elements do.
  return (hasEquality(element) ? type.withOperators(equalityOperators) : type) as Type<
    Output[],
    Input[],
    HasEquality<O> extends true ? ArrayTypeOperators : ArrayWithoutEqualityTypeOperators
  >
}
