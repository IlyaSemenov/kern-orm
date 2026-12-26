import * as dbTypes from "kern-db/types"

import { orderingOperators } from "../../expression/operators/ordering"
import type { EnumTypeOperators } from "../operators"
import type { Type } from "../type"
import { defineType } from "../type"

/** Creates a type of an existing PostgreSQL enum; values are ordered as declared in the enum. */
export function enumOf<const Values extends readonly string[]>(
  name: string,
  values: Values,
): Type<Values[number], Values[number], EnumTypeOperators> {
  return defineType(dbTypes.enum(name, values)).withOperators(orderingOperators)
}
