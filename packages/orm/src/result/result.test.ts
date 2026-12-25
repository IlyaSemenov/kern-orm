import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"
import type { DriverResult } from "kern-db"
import { NotFoundError, ResultDecodeError } from "kern-db"
import type { ResultRows } from "kern-db/builder"
import type { ResultMode } from "kern-db/builder"

import * as t from "../types"

import type { ResultConversion, ResultField, ResultPlan, StatementPlan } from "./result"
import { decodeResult, decodeStatement, RequiredRelationError } from "./result"

const fields: ResultField[] = [
  { key: "id", type: t.integer },
  { key: "title", type: t.text },
]

/** Plan of a query of all rows as records. */
function createRecordsPlan(fields: readonly ResultField[]): ResultPlan {
  return { fields, rows: "many", value: false }
}

describe("records", () => {
  it("decodes rows into records, keeping NULL as null", () => {
    expect(
      decodeResult(createRecordsPlan(fields), [
        ["1", "Draft"],
        ["2", null],
      ]),
    ).toEqual([
      { id: 1, title: "Draft" },
      { id: 2, title: null },
    ])
  })

  it("keeps a field whose decoder returns undefined", () => {
    const missing = t.text.transform({ decode: () => undefined })

    expect(decodeResult(createRecordsPlan([{ key: "id", type: missing }]), [["1"]])).toStrictEqual([
      { id: undefined },
    ])
  })

  it("decodes NULL of a field of a type that decodes it to a value as that value", () => {
    const payload = t.jsonb.nullable().transformWithNull({ decodeNull: () => undefined })

    expect(
      decodeResult(createRecordsPlan([fields[0]!, { key: "payload", type: payload }]), [
        ["1", null],
        ["2", "null"],
        ["3", '"x"'],
      ]),
    ).toStrictEqual([
      { id: 1, payload: undefined },
      { id: 2, payload: null },
      { id: 3, payload: "x" },
    ])
  })

  it("starts a record from the template of the plan, keeping its keys in order and its values as they are", () => {
    const value = { nested: true }
    const [record] = decodeResult(
      {
        ...createRecordsPlan(fields),
        recordTemplate: [
          { key: "before", value },
          { key: "id", value: undefined },
          { key: "after", value: undefined },
          { key: "title", value: undefined },
        ],
      },
      [["1", "Draft"]],
    ) as [Record<string, unknown>]

    expect(record).toStrictEqual({ before: value, id: 1, after: undefined, title: "Draft" })
    expect(record.before).toBe(value)
    expect(Object.keys(record)).toEqual(["before", "id", "after", "title"])
  })

  it("does not count the fields of the template in the width of a row", () => {
    expect(
      decodeResult({ ...createRecordsPlan([]), recordTemplate: [{ key: "note", value: "none" }] }, [
        [],
        [],
      ]),
    ).toEqual([{ note: "none" }, { note: "none" }])
    expect(() =>
      decodeResult({ ...createRecordsPlan([]), recordTemplate: [{ key: "note", value: "none" }] }, [
        ["none"],
      ]),
    ).toThrow(ResultDecodeError)
  })

  /** Creates the plan of a union whose second field is a Boolean value, nested rows, or absent by the query, and that of the rows of the union nested in a field. */
  const createVariantPlans = () => {
    const nested = createRecordsPlan(fields)
    const plan: ResultPlan = {
      fields: [
        { key: "id", type: t.integer },
        { key: "value", format: "text" },
        { key: "$query", format: "text" },
      ],
      variants: new Map([
        [
          "0",
          { fields: [fields[0], { key: "value", type: t.boolean }], recordTemplate: undefined },
        ],
        [
          "1",
          {
            fields: [fields[0], { key: "value", nested, asText: true }],
            recordTemplate: undefined,
          },
        ],
        ["2", { fields: [fields[0], undefined], recordTemplate: [{ key: "kind", value: "none" }] }],
      ]),
      rows: "many",
      value: false,
    }
    return { plan, packed: createRecordsPlan([{ key: "rows", nested: plan }]) }
  }

  it("decodes a row of a union by the variant of its last value, also in packed rows", () => {
    const { plan, packed } = createVariantPlans()
    const rows = [
      ["1", "t", "0"],
      ["2", '[["3","Draft"]]', "1"],
      ["4", null, "2"],
    ]
    const records = [
      { id: 1, value: true },
      { id: 2, value: [{ id: 3, title: "Draft" }] },
      { kind: "none", id: 4 },
    ]

    expect(decodeResult(plan, rows)).toStrictEqual(records)
    expect(decodeResult(packed, [[JSON.stringify(rows)]])).toStrictEqual([{ rows: records }])
  })

  it("rejects a row of another width than the result fields", () => {
    expect(() => decodeResult(createRecordsPlan(fields), [["1"]])).toThrow(ResultDecodeError)
    expect(() => decodeResult(createRecordsPlan(fields), [["1"]])).toThrow(
      "Driver returned a row of 1 values for 2 result fields",
    )
    expect(() => decodeResult(createRecordsPlan(fields), [["1", "Draft", "extra"]])).toThrow(
      "Driver returned a row of 3 values for 2 result fields",
    )
  })

  it("rejects a row of a union that does not match a variant", () => {
    const { plan, packed } = createVariantPlans()

    for (const row of [
      ["1", "t", "3"],
      ["1", "t", null],
    ]) {
      expect(getThrownError(() => decodeResult(plan, [row]))).toEqual(
        new ResultDecodeError(
          "Driver returned a row without the position of a query of its union",
          undefined,
        ),
      )
      expect(getThrownError(() => decodeResult(packed, [[JSON.stringify([row])]]))).toEqual(
        new ResultDecodeError(
          'Cannot decode result field "[0].rows[0]": Nested row without the position of a query of its union',
          "[0].rows[0]",
          { cause: new Error("Nested row without the position of a query of its union") },
        ),
      )
    }
    const extraValue = "Got a value of a field that the query of the row does not select"
    expect(() => decodeResult(plan, [["4", "Draft", "2"]])).toThrow(
      `Cannot decode result field "[0].value": ${extraValue}`,
    )
    expect(() => decodeResult(packed, [[JSON.stringify([["4", "Draft", "2"]])]])).toThrow(
      `Cannot decode result field "[0].rows[0].value": ${extraValue}`,
    )
    expect(() => decodeResult(packed, [[JSON.stringify([["2", ["[]"], "1"]])]])).toThrow(
      'Cannot decode result field "[0].rows[0].value": Nested value must be text, not an array',
    )
    expect(getThrownError(() => decodeResult(plan, [["1", "t"]]))).toEqual(
      new ResultDecodeError("Driver returned a row of 2 values for 3 result fields", undefined),
    )
  })

  it("rejects a missing value in a row of the right width", () => {
    const row = Array.from<string | null>({ length: 2 })
    row[0] = "1"

    expect(() => decodeResult(createRecordsPlan(fields), [row])).toThrow(
      'Cannot decode result field "[0].title": Driver returned no value',
    )
  })

  it("names the row and the field whose value fails to decode and keeps the error as its cause", () => {
    const failure = new Error("not a point")
    const point = t.text.transform({
      decode: (): string => {
        throw failure
      },
    })

    const rejection = getThrownError(() =>
      decodeResult(createRecordsPlan([...fields, { key: "location", type: point }]), [
        ["1", "Draft", null],
        ["2", "Final", "(1,2)"],
      ]),
    )

    expect(rejection).toBeInstanceOf(ResultDecodeError)
    expect(rejection).toMatchObject({
      message: 'Cannot decode result field "[1].location": not a point',
      path: "[1].location",
      cause: failure,
    })
  })

  it("keeps a thrown value that is not an Error as the cause", () => {
    const failure: unknown = Object.create(null)
    const point = t.text.transform({
      decode: (): string => {
        throw failure
      },
    })

    expect(
      getThrownError(() =>
        decodeResult(createRecordsPlan([{ key: "location", type: point }]), [["(1,2)"]]),
      ),
    ).toMatchObject({
      message: 'Cannot decode result field "[0].location"',
      cause: failure,
    })
  })
})

describe("values", () => {
  const titleField: ResultField = { key: "title", type: t.text }

  it("decodes rows into the values of their only field, keeping NULL as null", () => {
    expect(
      decodeResult({ fields: [titleField], rows: "many", value: true }, [["Draft"], [null]]),
    ).toEqual(["Draft", null])
    expect(decodeResult({ fields: [titleField], rows: "many", value: true }, [])).toEqual([])
  })

  it("rejects a value that does not match its field", () => {
    const point = t.text.transform({
      decode: (): string => {
        throw new Error("not a point")
      },
    })

    expect(() =>
      decodeResult({ fields: [titleField], rows: "many", value: true }, [["Draft", "extra"]]),
    ).toThrow("Driver returned a row of 2 values for 1 result fields")
    expect(() =>
      decodeResult({ fields: [{ key: "location", type: point }], rows: "many", value: true }, [
        ["(1,2)"],
      ]),
    ).toThrow('Cannot decode result field "[0].location": not a point')
  })
})

describe("one row", () => {
  const record: ResultMode = { rows: "one", value: false }
  const value: ResultMode = { rows: "one", value: true }
  const titleField: ResultField = { key: "title", type: t.text }

  it("decodes the row into a record or the value of its only field", () => {
    expect(decodeResult({ ...record, fields }, [["1", "Draft"]])).toEqual({ id: 1, title: "Draft" })
    expect(decodeResult({ ...value, fields: [{ key: "id", type: t.integer }] }, [["1"]])).toBe(1)
    expect(decodeResult({ ...value, fields: [titleField] }, [[null]])).toBeNull()
  })

  it("rejects without a row of rows one and with several rows, and gives null or undefined for rows nullable or optional", () => {
    expect(() => decodeResult({ ...record, fields }, [])).toThrow(NotFoundError)
    expect(() => decodeResult({ ...value, fields: [titleField] }, [])).toThrow(NotFoundError)
    expect(decodeResult({ ...record, rows: "nullable", fields }, [])).toBeNull()
    expect(decodeResult({ ...record, rows: "optional", fields }, [])).toBeUndefined()
    expect(decodeResult({ ...value, rows: "optional", fields: [titleField] }, [])).toBeUndefined()
    expect(() =>
      decodeResult({ ...record, rows: "optional", fields }, [
        ["1", "Draft"],
        ["2", "Final"],
      ]),
    ).toThrow("Query of one row returned 2 rows")
  })

  it("names the field whose value fails to decode without the index of the row", () => {
    const point = t.text.transform({
      decode: (): string => {
        throw new Error("not a point")
      },
    })

    expect(
      getThrownError(() =>
        decodeResult({ ...value, fields: [{ key: "location", type: point }] }, [["(1,2)"]]),
      ),
    ).toMatchObject({
      message: 'Cannot decode result field "location": not a point',
      path: "location",
    })
  })
})

describe("nested rows", () => {
  const labelField: ResultField = { key: "label", type: t.text }
  /** Field of nested records of `fields` in rows mode `rows`. */
  function nestedField(key: string, fields: readonly ResultField[], rows: ResultRows): ResultField {
    return { key, nested: { fields, rows, value: false } }
  }

  it("decodes an array of nested records from the JSON text of their field", () => {
    const plan = createRecordsPlan([
      { key: "name", type: t.text },
      nestedField("fields", [labelField, { key: "position", type: t.integer }], "many"),
    ])

    expect(
      decodeResult(plan, [
        ["Survey", '[["Name", "1"], [null, "2"]]'],
        ["Empty", "[]"],
      ]),
    ).toEqual([
      {
        name: "Survey",
        fields: [
          { label: "Name", position: 1 },
          { label: null, position: 2 },
        ],
      },
      { name: "Empty", fields: [] },
    ])
  })

  it("decodes a nested record of one row, rejecting without it unless it is nullable or optional", () => {
    const nullable = createRecordsPlan([nestedField("form", [labelField], "nullable")])
    const optional = createRecordsPlan([nestedField("form", [labelField], "optional")])
    const required = createRecordsPlan([nestedField("form", [labelField], "one")])

    expect(decodeResult(nullable, [['["Survey"]'], [null]])).toEqual([
      { form: { label: "Survey" } },
      { form: null },
    ])
    const [missing] = decodeResult(optional, [[null]]) as [Record<string, unknown>]
    expect(missing).toHaveProperty("form", undefined)
    expect(decodeResult(required, [['["Survey"]']])).toEqual([{ form: { label: "Survey" } }])
    expect(() => decodeResult(required, [[null]])).toThrow(NotFoundError)
    expect(() => decodeResult(required, [[null]])).toThrow(
      'Nested query of result field "[0].form" returned no rows',
    )
  })

  it("rejects a missing nested row with its path at any depth, naming the required relation that guarantees it", () => {
    const form: ResultField = {
      key: "form",
      nested: { fields: [labelField], rows: "one", value: false, guaranteedBy: "field.form" },
    }
    const plan = createRecordsPlan([
      nestedField("fields", [labelField, nestedField("first", [labelField], "one")], "many"),
      nestedField("options", [form], "many"),
    ])

    const notFound = getThrownError(() =>
      decodeResult(plan, [['[["Name", ["Survey"]], ["Email", null]]', "[]"]]),
    )
    const brokenRelation = getThrownError(() =>
      decodeResult(plan, [["[]", '[[["Survey"]], [null]]']]),
    )

    expect(notFound).toBeInstanceOf(NotFoundError)
    expect(notFound).toMatchObject({
      message: 'Nested query of result field "[0].fields[1].first" returned no rows',
      path: "[0].fields[1].first",
    })
    expect(brokenRelation).toBeInstanceOf(RequiredRelationError)
    expect(brokenRelation).toMatchObject({
      message:
        'Required relation "field.form" has no record for result field "[0].options[1].form"',
      relation: "field.form",
      path: "[0].options[1].form",
    })
  })

  it("tells a missing nested row from a NULL value of it", () => {
    const label: ResultField = {
      key: "label",
      nested: { fields: [labelField], rows: "optional", value: true },
    }
    const plan = createRecordsPlan([label, nestedField("fields", [label], "many")])

    expect(decodeResult(plan, [[null, '[[null], [[null]], [["Name"]]]']])).toEqual([
      { label: undefined, fields: [{ label: undefined }, { label: null }, { label: "Name" }] },
    ])
  })

  it("decodes NULL of a nested value of a type that decodes it to a value as that value, and a missing nested row by its rows mode", () => {
    const payloadField: ResultField = {
      key: "payload",
      type: t.jsonb.nullable().transformWithNull({ decodeNull: () => undefined }),
    }
    const payload: ResultField = {
      key: "payload",
      nested: { fields: [payloadField], rows: "nullable", value: true },
    }
    const plan = createRecordsPlan([payload, nestedField("jobs", [payloadField], "many")])

    expect(
      decodeResult(plan, [
        [null, '[[null], ["null"], ["1"]]'],
        ["[null]", "[]"],
      ]),
    ).toStrictEqual([
      { payload: null, jobs: [{ payload: undefined }, { payload: null }, { payload: 1 }] },
      { payload: undefined, jobs: [] },
    ])
  })

  it("decodes nested values, records without fields, and rows nested in them", () => {
    const labels: ResultField = {
      key: "labels",
      nested: { fields: [labelField], rows: "many", value: true },
    }
    const plan = createRecordsPlan([
      labels,
      nestedField("fields", [labelField, labels], "many"),
      nestedField("rows", [], "many"),
    ])

    expect(
      decodeResult(plan, [['[["Name"], [null]]', '[["Name", [["First"], ["Last"]]]]', "[[], []]"]]),
    ).toEqual([
      {
        labels: ["Name", null],
        fields: [{ label: "Name", labels: ["First", "Last"] }],
        rows: [{}, {}],
      },
    ])
  })

  it("names the path of a nested value that fails to decode and keeps its error as the cause", () => {
    const failure = new Error("not a point")
    const point = t.text.transform({
      decode: (): string => {
        throw failure
      },
    })
    const plan = createRecordsPlan([
      nestedField(
        "fields",
        [labelField, nestedField("options", [{ key: "location", type: point }], "many")],
        "many",
      ),
    ])

    const rejection = getThrownError(() =>
      decodeResult(plan, [['[["Name", []], ["Email", [["(1,2)"]]]]']]),
    )

    expect(rejection).toBeInstanceOf(ResultDecodeError)
    expect(rejection).toMatchObject({
      message: 'Cannot decode result field "[0].fields[1].options[0].location": not a point',
      path: "[0].fields[1].options[0].location",
      cause: failure,
    })
  })

  it("rejects nested rows that do not match the result fields", () => {
    const plan = createRecordsPlan([nestedField("fields", [labelField], "many")])
    const rejections = [
      ['{"label": "Name"}', '"[0].fields": Nested rows must be an array, not an object'],
      ['["Name"]', '"[0].fields[0]": Nested row must be an array, not a string'],
      ['[["Name", "Email"]]', '"[0].fields[0]": Nested row of 2 values for 1 result fields'],
      ["[[1]]", '"[0].fields[0].label": Nested value must be text, not a number'],
    ]
    for (const [text, message] of rejections) {
      expect(() => decodeResult(plan, [[text!]])).toThrow(`Cannot decode result field ${message}`)
    }
    expect(() => decodeResult(plan, [["[["]])).toThrow('Cannot decode result field "[0].fields": ')
  })
})

describe("conversion", () => {
  const value: ResultField[] = [{ key: "value", type: t.integer }]

  /** Plan of `rows` of one integer value, converted by `conversion`. */
  function createValuePlan(rows: ResultRows, conversion: Partial<ResultConversion>): ResultPlan {
    return {
      fields: value,
      rows,
      value: true,
      conversion: { maps: undefined, transform: undefined, ...conversion },
    }
  }

  /** Field of the nested rows of `plan`, of which a row of the driver holds the JSON. */
  function createNestedPlan(plan: ResultPlan): ResultPlan {
    return { fields: [{ key: "items", nested: plan }], rows: "one", value: false }
  }

  const increment = (row: unknown) => (row as number) + 1
  const count = (result: unknown) => (result as readonly unknown[]).length
  const failOnCall = (): never => {
    throw new Error("Unexpected call")
  }

  it("maps each row, and transforms the whole result after it", () => {
    expect(decodeResult(createValuePlan("many", { maps: [increment] }), [["1"], ["2"]])).toEqual([
      2, 3,
    ])
    expect(decodeResult(createValuePlan("many", { transform: count }), [["1"], ["2"]])).toBe(2)
    expect(decodeResult(createValuePlan("one", { maps: [increment] }), [["1"]])).toBe(2)
    expect(
      decodeResult(createValuePlan("many", { maps: [increment], transform: result => [result] }), [
        ["1"],
      ]),
    ).toEqual([[2]])
  })

  it("gives each map the arguments of Array.map, with the rows that the previous one returned", () => {
    const calls: unknown[][] = []
    const record = (row: unknown, index: number, rows: unknown[]) => {
      calls.push([row, index, [...rows]])
      return (row as number) * 10
    }
    const conversion = { maps: [record, record] }

    expect(decodeResult(createValuePlan("many", conversion), [["1"], ["2"]])).toEqual([100, 200])
    expect(calls.splice(0)).toEqual([
      [1, 0, [1, 2]],
      [2, 1, [1, 2]],
      [10, 0, [10, 20]],
      [20, 1, [10, 20]],
    ])

    expect(decodeResult(createValuePlan("one", conversion), [["1"]])).toBe(100)
    expect(calls.splice(0)).toEqual([
      [1, 0, [1]],
      [10, 0, [10]],
    ])

    const nested = createNestedPlan(createValuePlan("many", { maps: [record] }))
    expect(decodeResult({ ...nested, rows: "many" }, [['[["1"],["2"]]'], ['[["3"]]']])).toEqual([
      { items: [10, 20] },
      { items: [30] },
    ])
    expect(calls).toEqual([
      [1, 0, [1, 2]],
      [2, 1, [1, 2]],
      [3, 0, [3]],
    ])
  })

  it("visits replaced elements and ignores appended elements", () => {
    const change = (row: unknown, index: number, rows: unknown[]) => {
      if (index === 0) {
        rows[1] = 20
        rows.push(30)
      }
      return row
    }

    expect(decodeResult(createValuePlan("many", { maps: [change] }), [["1"], ["2"]])).toEqual([
      1, 20,
    ])
  })

  it("visits a removed element as undefined, keeping the number of rows", () => {
    const describeAndClear = (row: unknown, _index: number, rows: unknown[]) => {
      rows.length = 0
      return `value ${String(row)}`
    }

    expect(
      decodeResult(createValuePlan("many", { maps: [describeAndClear] }), [["1"], ["2"]]),
    ).toEqual(["value 1", "value undefined"])
  })

  it("checks the full row width but keeps extra fields out of driver and nested records", () => {
    const plan: ResultPlan = {
      ...createRecordsPlan([...fields, { key: "rank", type: t.integer }]),
      conversion: {
        maps: undefined,
        transform: undefined,
        attach: { extra: 1, apply: (item, row) => ({ item, rank: row[2] }) },
      },
    }
    const rows = [
      ["1", "Draft", "3"],
      ["2", "Final", "4"],
    ]
    const items = [
      { item: { id: 1, title: "Draft" }, rank: "3" },
      { item: { id: 2, title: "Final" }, rank: "4" },
    ]
    expect(decodeResult(plan, rows)).toEqual(items)
    expect(decodeResult(createNestedPlan(plan), [[JSON.stringify(rows)]])).toEqual({ items })

    expect(getThrownError(() => decodeResult(plan, [["1", "Draft"]]))).toEqual(
      new ResultDecodeError("Driver returned a row of 2 values for 3 result fields", undefined),
    )
    expect(
      getThrownError(() => decodeResult(createNestedPlan(plan), [['[["1","Draft"]]']])),
    ).toEqual(
      new ResultDecodeError(
        'Cannot decode result field "items[0]": Nested row of 2 values for 3 result fields',
        "items[0]",
        { cause: new Error("Nested row of 2 values for 3 result fields") },
      ),
    )
  })

  it("does not map a missing row, and transforms its result", () => {
    for (const rows of ["optional", "nullable"] as const) {
      const missing = rows === "optional" ? undefined : null

      expect(decodeResult(createValuePlan(rows, { maps: [failOnCall] }), [])).toBe(missing)
      expect(
        decodeResult(
          createValuePlan(rows, { maps: [failOnCall], transform: result => [result] }),
          [],
        ),
      ).toEqual([missing])
    }
  })

  it("maps a row that decodes to null or undefined, which is not a missing row", () => {
    const describeValue = (row: unknown) => `value ${String(row)}`
    const plan = createValuePlan("optional", { maps: [describeValue] })
    const empty: ResultField[] = [
      { key: "value", type: t.text.transform({ decode: () => undefined }) },
    ]

    expect(decodeResult(plan, [[null]])).toBe("value null")
    expect(decodeResult({ ...plan, fields: empty }, [["text"]])).toBe("value undefined")
    expect(decodeResult(createValuePlan("many", { maps: [describeValue] }), [[null]])).toEqual([
      "value null",
    ])
  })

  it("rejects a missing row of rows one before it converts", () => {
    expect(
      getThrownError(() =>
        decodeResult(createValuePlan("one", { maps: [failOnCall], transform: failOnCall }), []),
      ),
    ).toEqual(new NotFoundError("Query returned no rows"))
  })

  it("converts nested rows, whose missing row it tells by their JSON", () => {
    const decodeNested = (plan: ResultPlan, json: string | null) =>
      decodeResult(createNestedPlan(plan), [[json]])

    expect(decodeNested(createValuePlan("many", { maps: [increment] }), '[["1"],["2"]]')).toEqual({
      items: [2, 3],
    })
    expect(decodeNested(createValuePlan("many", { transform: count }), "[]")).toEqual({ items: 0 })
    expect(decodeNested(createValuePlan("one", { maps: [increment] }), '["1"]')).toEqual({
      items: 2,
    })
    expect(decodeNested(createValuePlan("optional", { maps: [increment] }), null)).toStrictEqual({
      items: undefined,
    })
    expect(decodeNested(createValuePlan("nullable", { transform: () => "none" }), null)).toEqual({
      items: "none",
    })
    expect(
      decodeNested(
        createValuePlan("optional", { maps: [row => `value ${String(row)}`] }),
        "[null]",
      ),
    ).toEqual({ items: "value null" })
    expect(() => decodeNested(createValuePlan("one", { maps: [failOnCall] }), null)).toThrow(
      NotFoundError,
    )
  })

  describe("failures", () => {
    const failure = new RangeError("Out of range")
    const fail = (): never => {
      throw failure
    }
    const failOnSecond = (row: unknown): unknown => {
      if (row === 2) {
        throw failure
      }
      return row
    }

    /** Returns the `ResultDecodeError` that decoding by `plan` rejects with, checking its cause. */
    function captureDecodeError(plan: ResultPlan, rows: readonly (readonly string[])[]) {
      const error = getThrownError(() => decodeResult(plan, rows)) as ResultDecodeError
      expect(error).toBeInstanceOf(ResultDecodeError)
      expect(error.cause).toBe(failure)
      return error
    }

    it("names the index of a row of an executed query that map fails on", () => {
      const error = captureDecodeError(createValuePlan("many", { maps: [failOnSecond] }), [
        ["1"],
        ["2"],
      ])

      expect(error.path).toBe("[1]")
      expect(error.message).toBe('Cannot decode result field "[1]": Out of range')
    })

    it("has no path for the only row and the whole result of an executed query", () => {
      for (const plan of [
        createValuePlan("one", { maps: [fail] }),
        createValuePlan("one", { transform: fail }),
        createValuePlan("many", { transform: fail }),
      ]) {
        const error = captureDecodeError(plan, [["1"]])

        expect(error.path).toBeUndefined()
        expect(error.message).toBe("Cannot convert the result: Out of range")
      }
    })

    it("names the field of nested rows that a conversion fails on, with the index of a row of map", () => {
      const nested = createNestedPlan(createValuePlan("many", { maps: [failOnSecond] }))
      expect(captureDecodeError(nested, [['[["1"],["2"]]']]).path).toBe("items[1]")

      const transformed = createNestedPlan(createValuePlan("many", { transform: fail }))
      expect(captureDecodeError(transformed, [["[]"]]).path).toBe("items")

      const mapped = createNestedPlan(createValuePlan("one", { maps: [fail] }))
      expect(captureDecodeError(mapped, [['["1"]']]).path).toBe("items")

      const deep = createNestedPlan({
        fields: [{ key: "children", nested: createValuePlan("many", { maps: [failOnSecond] }) }],
        rows: "many",
        value: false,
      })
      expect(captureDecodeError(deep, [['[[[["1"]]],[[["2"]]]]']]).path).toBe(
        "items[1].children[0]",
      )
    })

    it("adds the index of the row of an executed query before the field", () => {
      const plan: ResultPlan = {
        fields: [{ key: "items", nested: createValuePlan("many", { transform: fail }) }],
        rows: "many",
        value: false,
      }

      expect(captureDecodeError(plan, [["[]"]]).path).toBe("[0].items")
    })

    it("does not describe a thrown value other than an Error", () => {
      const error = getThrownError(() =>
        decodeResult(
          createValuePlan("one", {
            maps: [
              () => {
                // oxlint-disable-next-line no-throw-literal -- a callback may throw anything
                throw "failure"
              },
            ],
          }),
          [["1"]],
        ),
      ) as ResultDecodeError

      expect(error.message).toBe("Cannot convert the result")
      expect(error.cause).toBe("failure")
    })
  })
})

describe("statements", () => {
  /** Result of a statement of `rows` whose command tag reports `count` rows. */
  function createDriverResult(count: number, rows: DriverResult["rows"] = []): DriverResult {
    return { command: "UPDATE", count, columns: [], rows }
  }

  it("decodes the rows of a statement whose rows are its result", () => {
    const plan: StatementPlan = { ...createRecordsPlan(fields), counted: undefined }

    expect(decodeStatement(plan, createDriverResult(1, [["1", "Draft"]]))).toEqual([
      { id: 1, title: "Draft" },
    ])
  })

  it("resolves to the number of the rows that a mutation changes", () => {
    const plan: StatementPlan = {
      fields: [],
      rows: "many",
      value: false,
      counted: "number",
    }

    expect(decodeStatement(plan, createDriverResult(3))).toBe(3)
    expect(decodeStatement(plan, createDriverResult(0))).toBe(0)
  })

  it("rejects without the row of a mutation of one row unless it is optional or nullable, and with several rows", () => {
    const plan: StatementPlan = {
      fields: [],
      rows: "one",
      value: false,
      counted: "number",
    }

    expect(decodeStatement(plan, createDriverResult(1))).toBe(1)
    expect(() => decodeStatement(plan, createDriverResult(0))).toThrow(NotFoundError)
    expect(() => decodeStatement(plan, createDriverResult(0))).toThrow(
      "Query found no row to change",
    )
    expect(() => decodeStatement(plan, createDriverResult(2))).toThrow(
      "Query of one row changed 2 rows",
    )
    for (const rows of ["optional", "nullable"] as const) {
      expect(decodeStatement({ ...plan, rows }, createDriverResult(0))).toBe(0)
      expect(() => decodeStatement({ ...plan, rows }, createDriverResult(2))).toThrow(
        "Query of one row changed 2 rows",
      )
    }
  })

  it("resolves to as many records without fields as a mutation changes rows, in its rows mode", () => {
    const plan: StatementPlan = {
      fields: [],
      rows: "many",
      value: false,
      counted: "records",
    }

    expect(decodeStatement(plan, createDriverResult(2))).toEqual([{}, {}])
    expect(decodeStatement(plan, createDriverResult(0))).toEqual([])
    expect(decodeStatement({ ...plan, rows: "one" }, createDriverResult(1))).toEqual({})
    expect(() => decodeStatement({ ...plan, rows: "one" }, createDriverResult(0))).toThrow(
      "Query found no row to change",
    )
    expect(() => decodeStatement({ ...plan, rows: "optional" }, createDriverResult(2))).toThrow(
      "Query of one row changed 2 rows",
    )
    expect(decodeStatement({ ...plan, rows: "optional" }, createDriverResult(0))).toBeUndefined()
    expect(decodeStatement({ ...plan, rows: "nullable" }, createDriverResult(0))).toBeNull()
  })
})
