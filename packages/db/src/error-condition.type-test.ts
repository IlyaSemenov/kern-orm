import { describe, expectTypeOf, test } from "bun:test"

import type { QueryError } from "./driver-error"
import { isForeignKeyViolation, isQueryError, isUniqueViolation } from "./error-condition"

declare const error: unknown
declare const queryError: QueryError
declare const constraint: string
declare const optionalConstraint: string | undefined

describe("isQueryError", () => {
  test("narrows the code of the error to the codes of the condition", () => {
    if (isQueryError(error, "unique_violation")) {
      expectTypeOf(error).toExtend<QueryError>()
      expectTypeOf(error.code).toEqualTypeOf<"23505">()
    }
    if (isQueryError(error, "null_value_not_allowed")) {
      expectTypeOf(error.code).toEqualTypeOf<"22004" | "39004">()
    }
    if (isQueryError(error, "integrity_constraint_violation")) {
      expectTypeOf(error.code).toEqualTypeOf<`23${string}`>()
    }
    if (isQueryError(error, "transaction_rollback")) {
      expectTypeOf(error.code).toEqualTypeOf<`40${string}`>()
    }
  })

  test("keeps a QueryError where the check fails", () => {
    if (!isQueryError(queryError, "unique_violation")) {
      expectTypeOf(queryError).toEqualTypeOf<QueryError>()
    }
  })

  test("takes only the conditions of PostgreSQL", () => {
    // @ts-expect-error a misspelled condition
    isQueryError(error, "unique_violaton")
  })
})

describe("isUniqueViolation", () => {
  test("narrows the code of the error, and its constraint to the given one", () => {
    if (isUniqueViolation(error)) {
      expectTypeOf(error).toExtend<QueryError>()
      expectTypeOf(error.code).toEqualTypeOf<"23505">()
      expectTypeOf(error.constraint).toEqualTypeOf<string | undefined>()
    }
    if (isUniqueViolation(error, "form_name_key")) {
      expectTypeOf(error.code).toEqualTypeOf<"23505">()
      expectTypeOf(error.constraint).toEqualTypeOf<"form_name_key">()
    }
    if (isUniqueViolation(error, constraint)) {
      expectTypeOf(error.constraint).toEqualTypeOf<string>()
    }
  })

  test("keeps a unique violation where the check of another constraint fails", () => {
    if (isUniqueViolation(error)) {
      if (isUniqueViolation(error, "form_name_key")) {
        // a check of another constraint follows
      } else if (isUniqueViolation(error, constraint)) {
        expectTypeOf(error.constraint).toEqualTypeOf<string>()
      } else {
        expectTypeOf(error.code).toEqualTypeOf<"23505">()
      }
    }
    if (isUniqueViolation(error, "form_name_key")) {
      if (!isUniqueViolation(error, "form_slug_key")) {
        expectTypeOf(error.constraint).toEqualTypeOf<"form_name_key">()
      }
    }
  })

  test("takes only a constraint that is a string", () => {
    // @ts-expect-error a constraint that may be undefined
    isUniqueViolation(error, optionalConstraint)
  })
})

describe("isForeignKeyViolation", () => {
  test("narrows the error code to either SQLSTATE and the constraint to the given name", () => {
    if (isForeignKeyViolation(error)) {
      expectTypeOf(error).toExtend<QueryError>()
      expectTypeOf(error.code).toEqualTypeOf<"23503" | "23001">()
      expectTypeOf(error.constraint).toEqualTypeOf<string | undefined>()
    }
    if (isForeignKeyViolation(error, "form_field_form_id_fkey")) {
      expectTypeOf(error.code).toEqualTypeOf<"23503" | "23001">()
      expectTypeOf(error.constraint).toEqualTypeOf<"form_field_form_id_fkey">()
    }
  })

  test("keeps a foreign key violation where the check of another constraint fails", () => {
    if (isForeignKeyViolation(error)) {
      if (!isForeignKeyViolation(error, "form_field_form_id_fkey")) {
        expectTypeOf(error.code).toEqualTypeOf<"23503" | "23001">()
      }
    }
  })

  test("takes only a constraint that is a string", () => {
    // @ts-expect-error a constraint that may be undefined
    isForeignKeyViolation(error, optionalConstraint)
  })
})
