import * as dbTypes from "kern-db/types"

import { orderingOperators } from "../../expression/operators/ordering"
import type { NetworkTypeOperators } from "../operators"
import type { Type } from "../type"
import { defineType } from "../type"

/** IP address with an optional netmask as a string, such as `192.168.0.1`. */
export const inet: Type<string, string, NetworkTypeOperators> = /* @__PURE__ */ defineType(
  dbTypes.inet,
).withOperators(orderingOperators)

/** IP network as a string, such as `10.0.0.0/8`. */
export const cidr: Type<string, string, NetworkTypeOperators> = /* @__PURE__ */ defineType(
  dbTypes.cidr,
).withOperators(orderingOperators)
