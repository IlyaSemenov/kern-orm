import * as dbTypes from "kern-db/types"

import { orderingOperators } from "../../expression/operators/ordering"
import type { UuidTypeOperators } from "../operators"
import type { Type } from "../type"
import { defineType } from "../type"

/** UUID as a string. */
export const uuid: Type<string, string, UuidTypeOperators> = /* @__PURE__ */ defineType(
  dbTypes.uuid,
).withOperators(orderingOperators)
