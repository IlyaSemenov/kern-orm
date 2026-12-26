import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"
import type { DerivableType } from "kern-db"
import { defineType as defineDbType } from "kern-db"
import { isType as isDbType } from "kern-db/builder"
import { jsonb as dbJsonb } from "kern-db/types"

import { orderingOperators } from "../expression/operators/ordering"
import { sql } from "../expression/sql"

import { jsonb } from "./builtins/json"
import { numeric } from "./builtins/numeric"
import { text } from "./builtins/text"
import { defineType, describeRejectedDbType, isType } from "./type"

describe("defineType", () => {
  const dbVector = defineDbType({ sqlType: "vector" })
    .transform({
      decode: text => JSON.parse(text) as number[],
      encode: (value: number[]) => JSON.stringify(value),
    })
    .withParameters((dimensions: number) => `vector(${dimensions})`)

  it("defines a type of the text representations as they are", () => {
    const ltree = defineType({ sqlType: "ltree" })

    expect(ltree.sqlType).toBe("ltree")
    expect(ltree.castType).toBe("ltree")
    expect(ltree.isNullable).toBe(false)
    expect(ltree.decode(ltree.encode("a.b"))).toBe("a.b")
    expect(ltree.operators).toEqual({})
  })

  it("defines a type from a type of kern-db, with its values and type parameters", () => {
    const vector = defineType(dbVector)

    expect(vector.sqlType).toBe("vector")
    expect(vector.with(1536).sqlType).toBe("vector(1536)")
    expect(vector.with(1536).castType).toBe("vector")
    expect(vector.with(3).nullable().isNullable).toBe(true)
    expect(vector.decode("[1,2]")).toEqual([1, 2])
    expect(vector.operators).toEqual({})
  })

  it("defines a type from another type, with its values and type parameters and without its operators", () => {
    const plain = defineType(numeric.nullable())

    expect(plain.operators).toEqual({})
    expect(plain.sqlType).toBe("numeric")
    expect(plain.isNullable).toBe(true)
    expect(plain.encode).toBe(numeric.encode)
    expect(plain.with(10, 2).sqlType).toBe("numeric(10,2)")
    expect(plain.with(10, 2).operators).toEqual({})
    expect(plain.transform({ decode: Number }).decode("12.50")).toBe(12.5)
    expect(isType(plain.with(10, 2))).toBe(true)
  })

  it("defines a type that encodes and decodes by the functions of its type of kern-db", () => {
    const vector = defineType(dbVector).withOperators(orderingOperators)

    expect(vector.encode).toBe(dbVector.encode)
    expect(vector.decode).toBe(dbVector.decode)
    expect(vector.nullable().with(3).decode).toBe(dbVector.decode)
  })

  it("defines a type with the read expression of its options or of its type of kern-db, which the types derived from it keep", () => {
    const read = (value: string) => `extract(epoch from ${value})`
    const epoch = defineType({ sqlType: "timestamptz", read })

    expect(epoch.read).toBe(read)
    expect(defineType(defineDbType({ sqlType: "timestamptz", read })).read).toBe(read)
    expect(defineType(epoch).read).toBe(read)
    expect(
      epoch.withOperators(orderingOperators).nullable().transform({ decode: Number }).read,
    ).toBe(read)
    expect(text.read).toBeUndefined()
  })

  it("requires transformWithNull after defineType so expressions retain the NULL decoder", () => {
    const error = new TypeError(
      "defineType() of kern-orm received a mapped type; call defineType() on the base type before transformWithNull()",
    )
    const decodeNull = () => undefined
    const dbJson = defineDbType({ sqlType: "jsonb" })
    // A caller can also reach the ORM implementation through the database type contract.
    const dbText: DerivableType<string> = text

    for (const mapped of [
      dbJson.transformWithNull({ decodeNull }),
      dbText.transformWithNull({ decodeNull }),
      jsonb.transformWithNull({ decodeNull }),
    ]) {
      // @ts-expect-error A mapped type cannot be wrapped again.
      expect(getThrownError(() => defineType(mapped))).toEqual(error)
    }
    const payload = defineType(dbJsonb).nullable().transformWithNull({ decodeNull })
    expect(payload.decodeNull).toBe(decodeNull)
  })

  it("defines a type that is a type of kern-db, unlike a column of it", () => {
    const vector = defineType(dbVector)

    expect(isDbType(vector)).toBe(true)
    expect(isDbType(vector.withOperators(orderingOperators).with(3).nullable())).toBe(true)
    expect(isDbType(vector.columnName("embedding"))).toBe(false)
  })

  it("defines a type that cannot be changed", () => {
    expect(Object.isFrozen(defineType(dbVector))).toBe(true)
    expect(Object.isFrozen(defineType(dbVector).nullable())).toBe(true)
  })
})

describe("isType", () => {
  it("takes a type, and neither a type of kern-db without operators nor a column", () => {
    const dbType = defineDbType({ sqlType: "ltree" })

    expect(isType(defineType(dbType))).toBe(true)
    expect(isType(dbType)).toBe(false)
    expect(isType(defineType(dbType).unique())).toBe(false)
    // @ts-expect-error A type of kern-db is not a type of kern-orm.
    expect(() => sql(dbType)).toThrow("sql() accepts a type")
  })
})

describe("describeRejectedDbType", () => {
  it("hints defineType for a type of kern-db, and describes no value that is not a type of kern-db", () => {
    const dbType = defineDbType({ sqlType: "ltree" })

    expect(describeRejectedDbType(dbType)).toBe(
      "a type of kern-db, which has no operators; take a built-in type from kern-orm/types, or create a type from it with defineType() of kern-orm",
    )
    expect(describeRejectedDbType(defineType(dbType).unique())).toBeUndefined()
    expect(describeRejectedDbType("ltree")).toBeUndefined()
  })
})

describe("operators", () => {
  it("stay the same on a type derived from the type they were added to", () => {
    const amount = numeric.withOperators({
      isZero: self => sql`${self} = 0`,
    })
    const { operators } = amount

    expect(Object.isFrozen(operators)).toBe(true)
    expect(amount.nullable().operators).toBe(operators)
    expect(amount.transform({ decode: Number }).operators).toBe(operators)
    expect(amount.with(10, 2).operators).toBe(operators)
    expect(amount.withParameters((precision: number) => `numeric(${precision})`).operators).toBe(
      operators,
    )
    expect(amount.of<"0">().operators).toBe(operators)
  })
})

describe("transformWithNull", () => {
  const decodeMissing = () => undefined

  it("keeps the NULL decoder through changes of operators and type parameters", () => {
    const payload = jsonb.nullable().transformWithNull({ decodeNull: decodeMissing })

    expect(payload.isNullable).toBe(true)
    expect(payload.decodeNull).toBe(decodeMissing)
    expect(payload.operators).toBe(jsonb.operators)
    expect(payload.withOperators({}).decodeNull).toBe(decodeMissing)
    expect(payload.withParameters(() => "jsonb").with().decodeNull).toBe(decodeMissing)
    expect(payload.columnName("data").type.decodeNull).toBe(decodeMissing)
    expect(jsonb.nullable().decodeNull).toBeUndefined()
  })

  it("reads NULL of a numeric type as undefined", () => {
    const amount = numeric.nullable().transformWithNull({ decodeNull: decodeMissing })
    expect(amount.decodeNull).toBe(decodeMissing)
  })

  it("rejects a later change of the values of a type that decodes NULL to a value", () => {
    const payload = jsonb.nullable().transformWithNull({ decodeNull: decodeMissing })

    for (const [method, change] of [
      // @ts-expect-error A final conversion rejects further changes.
      ["transform", () => payload.transform({ decode: value => ({ value }) })],
      // @ts-expect-error A final conversion rejects further changes.
      ["of", () => payload.of<{ url: string }>()],
      // @ts-expect-error A final conversion rejects further changes.
      ["nullable", () => payload.nullable()],
    ] as const) {
      expect(getThrownError(change)).toEqual(
        new TypeError(`${method}() cannot follow transformWithNull()`),
      )
    }
    // @ts-expect-error A final conversion rejects further changes.
    expect(getThrownError(() => payload.transformWithNull({ decodeNull: () => false }))).toEqual(
      new TypeError("transformWithNull() cannot follow transformWithNull()"),
    )
  })
})

describe("of", () => {
  it("narrows the values only in types, keeping the type", () => {
    expect<unknown>(text.of<"a" | "b">()).toBe(text)
  })
})
