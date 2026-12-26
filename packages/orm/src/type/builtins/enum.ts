import * as dbTypes from "kern-db/types"

import { orderingOperators } from "../../expression/operators/ordering"
import type { EnumTypeOperators } from "../operators"
import type { Type } from "../type"
import { defineType } from "../type"

/**
 * Creates a type of an existing PostgreSQL enum; values are ordered as declared in the enum.
 *
 * `name` is SQL text, so quote a name that has capital letters or special characters, such as `enum('"FormStatus"', values)`.
 * The enum is in the PostgreSQL schema of the `Db`, whatever that of the table of a column, unless the name has a schema of its own, such as `public.form_status`.
 * For a `Db` without `schemaName`, PostgreSQL finds an enum named without a schema through `search_path`.
 */
export function enumOf<const Values extends readonly string[]>(
  name: string,
  values: Values,
): Type<Values[number], Values[number], EnumTypeOperators> {
  return defineType(dbTypes.enum(name, values)).withOperators(orderingOperators)
}
