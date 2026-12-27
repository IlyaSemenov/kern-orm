import { describe, expect, it } from "bun:test"

import { describePostgres } from "@kern-orm/test-harness/postgres"

import { ConnectionError, QueryError } from "./driver-error"
import { isForeignKeyViolation, isQueryError, isUniqueViolation } from "./error-condition"

/** `QueryError` of the SQLSTATE `code`, and of the violated `constraint` if given. */
function createQueryError(code: string, constraint?: string): QueryError {
  return new QueryError("rejected", { code, constraint })
}

describe("isQueryError", () => {
  it("tells a QueryError by the condition of its code", () => {
    expect(isQueryError(createQueryError("23505"), "unique_violation")).toBe(true)
    expect(isQueryError(createQueryError("23503"), "unique_violation")).toBe(false)
  })

  it("matches the condition of a class by every code of the class, also one that the table lacks", () => {
    for (const code of ["23000", "23505", "23599"]) {
      expect(isQueryError(createQueryError(code), "integrity_constraint_violation")).toBe(true)
    }
    expect(isQueryError(createQueryError("23000"), "unique_violation")).toBe(false)
    expect(isQueryError(createQueryError("40001"), "integrity_constraint_violation")).toBe(false)
  })

  it("matches a condition of two codes by either of them", () => {
    expect(isQueryError(createQueryError("22004"), "null_value_not_allowed")).toBe(true)
    expect(isQueryError(createQueryError("39004"), "null_value_not_allowed")).toBe(true)
  })

  it("recognizes a QueryError of another copy of kern-db, and no other error with a code", () => {
    const otherCopyError = Object.assign(new Error("duplicate key"), {
      [Symbol.for("kern-db.QueryError")]: true,
      code: "23505",
    })
    const clientError = Object.assign(new Error("duplicate key"), {
      code: "23505",
    })

    expect(isQueryError(otherCopyError, "unique_violation")).toBe(true)
    for (const value of [clientError, new ConnectionError("lost"), { code: "23505" }, null]) {
      expect(isQueryError(value, "unique_violation")).toBe(false)
    }
  })
})

describe("isUniqueViolation", () => {
  it("matches any unique violation when the constraint name is omitted", () => {
    expect(isUniqueViolation(createQueryError("23505", "form_name_key"))).toBe(true)
    expect(isUniqueViolation(createQueryError("23505"))).toBe(true)
    expect(isUniqueViolation(createQueryError("23503", "form_field_form_id_fkey"))).toBe(false)
  })

  it("tells a unique violation of the constraint", () => {
    expect(isUniqueViolation(createQueryError("23505", "form_name_key"), "form_name_key")).toBe(
      true,
    )
    expect(isUniqueViolation(createQueryError("23505", "form_slug_key"), "form_name_key")).toBe(
      false,
    )
    expect(isUniqueViolation(createQueryError("23505"), "form_name_key")).toBe(false)
    expect(isUniqueViolation(createQueryError("23503", "form_name_key"), "form_name_key")).toBe(
      false,
    )
  })

  it("recognizes a QueryError of another copy of kern-db, and no other error with a code", () => {
    const otherCopyError = Object.assign(new Error("duplicate key"), {
      [Symbol.for("kern-db.QueryError")]: true,
      code: "23505",
      constraint: "form_name_key",
    })
    const clientError = Object.assign(new Error("duplicate key"), {
      code: "23505",
      constraint: "form_name_key",
    })

    expect(isUniqueViolation(otherCopyError, "form_name_key")).toBe(true)
    expect(isUniqueViolation(clientError)).toBe(false)
    expect(isUniqueViolation(clientError, "form_name_key")).toBe(false)
  })
})

describe("isForeignKeyViolation", () => {
  it("matches any foreign key violation, including RESTRICT, when the constraint name is omitted", () => {
    for (const code of ["23503", "23001"]) {
      expect(isForeignKeyViolation(createQueryError(code, "form_field_form_id_fkey"))).toBe(true)
      expect(isForeignKeyViolation(createQueryError(code))).toBe(true)
    }
    expect(isForeignKeyViolation(createQueryError("23505", "form_name_key"))).toBe(false)
  })

  it("matches only the named foreign key", () => {
    const constraint = "form_field_form_id_fkey"
    for (const code of ["23503", "23001"]) {
      expect(isForeignKeyViolation(createQueryError(code, constraint), constraint)).toBe(true)
      expect(isForeignKeyViolation(createQueryError(code, "form_owner_fkey"), constraint)).toBe(
        false,
      )
      expect(isForeignKeyViolation(createQueryError(code), constraint)).toBe(false)
    }
    expect(isForeignKeyViolation(createQueryError("23505", constraint), constraint)).toBe(false)
  })

  it("recognizes a QueryError of another copy of kern-db, and no other error with a code", () => {
    const fields = { code: "23503", constraint: "form_field_form_id_fkey" }
    const otherCopyError = Object.assign(new Error("rejected"), {
      [Symbol.for("kern-db.QueryError")]: true,
      ...fields,
    })
    const clientError = Object.assign(new Error("rejected"), fields)

    expect(isForeignKeyViolation(otherCopyError, "form_field_form_id_fkey")).toBe(true)
    expect(isForeignKeyViolation(clientError)).toBe(false)
  })
})

describePostgres("isForeignKeyViolation in PostgreSQL", ({ database, testTransaction }) => {
  it("recognizes foreign key violations on insert and on delete with NO ACTION or RESTRICT", () =>
    testTransaction(async () => {
      await database.script(`
        CREATE TABLE parent (id integer PRIMARY KEY);
        CREATE TABLE checked (parent_id integer CONSTRAINT checked_fkey REFERENCES parent);
        CREATE TABLE restricted (parent_id integer CONSTRAINT restricted_fkey REFERENCES parent ON DELETE RESTRICT);
        INSERT INTO parent VALUES (1), (2);
        INSERT INTO checked VALUES (1);
        INSERT INTO restricted VALUES (2);
      `)
      /** Returns the error of `statement`, run in a nested transaction, so that the enclosing one continues. */
      const getError = (statement: string) =>
        database.transaction(() => database.script(statement)).catch((error: unknown) => error)

      const insertError = await getError("INSERT INTO checked VALUES (3)")
      expect(isForeignKeyViolation(insertError, "checked_fkey")).toBe(true)
      const deleteError = await getError("DELETE FROM parent WHERE id = 1")
      expect(isForeignKeyViolation(deleteError, "checked_fkey")).toBe(true)
      const restrictError = await getError("DELETE FROM parent WHERE id = 2")
      expect(isForeignKeyViolation(restrictError, "restricted_fkey")).toBe(true)
    }))
})
