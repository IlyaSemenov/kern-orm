// Fixed fields of selections: fields whose values a record takes from code, which never reach PostgreSQL.

import { operandNode } from "../expression/expression"

/**
 * Field of a selection whose value is `T`, made by `fixed`.
 *
 * It is not an expression: it has no SQL, so only a selection takes it.
 */
export class Fixed<out T> {
  constructor(
    /** Value of the field in every record, which the query returns as it is. */
    readonly value: T,
  ) {
    Object.freeze(this)
  }

  /** Rejects the fixed field as an operand of an expression: a statement has no SQL of it. */
  [operandNode](): never {
    throw new TypeError(
      "fixed() creates only a selected field, which has no SQL; pass a value to an expression through param",
    )
  }
}

// The constraint includes `null`, a primitive, so that TypeScript keeps a literal type such as of `fixed("none")`, while `const` would also make objects and arrays readonly.
/**
 * Creates a field of a selection with `value` in every record, without selecting anything in SQL: the query returns the value itself, not a copy of it, whatever it is.
 *
 * It lets a branch of a selection skip a column or a nested query, such as `withHint ? field.hint : fixed(null)`.
 * To use a value in SQL, such as in a condition, pass it through `param` instead.
 */
export function fixed<T extends {} | null | undefined>(value: T): Fixed<T> {
  return new Fixed(value)
}
