import * as dbTypes from "kern-db/types"

import { equalityOperators } from "../../expression/operators/equality"
import type { ByteaTypeOperators } from "../operators"
import type { Type } from "../type"
import { defineType } from "../type"

/** Binary data; PostgreSQL represents it in hex, which requires the default `bytea_output` setting. */
export const bytea: Type<Uint8Array, Uint8Array, ByteaTypeOperators> = /* @__PURE__ */ defineType(
  dbTypes.bytea,
).withOperators(equalityOperators)
