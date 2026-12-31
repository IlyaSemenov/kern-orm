import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"
import { createRecordingDriver } from "@kern-orm/test-harness/recording-driver"
import type { JsonNull } from "kern-db"
import {
  createDatabase,
  defineType as defineDbType,
  jsonNull,
  NotFoundError,
  ResultDecodeError,
} from "kern-db"

import { describePostgres, serverVersion } from "../../testing/postgres"
import { bindSchema } from "../execution/db"
import { desc } from "../query/order"
import { from } from "../query/select"
import { many, one } from "../schema/relation"
import { defineSchema } from "../schema/schema"
import { declareTable } from "../table/table"
import * as t from "../types"

import { count } from "./aggregates"
import { getType, toNode } from "./expression"
import { assumeNotNull, caseWhen, cast, coalesce, greatest, least, positionIn } from "./functions"
import { and } from "./predicates"
import { param, sql } from "./sql"

const scoreType = t.integer.transform({
  decode: value => ({ value }),
  encode: (score: { value: number }) => score.value,
})

const form = declareTable("form", {
  id: t.uuid.primaryKey(),
  name: t.text,
  hint: t.text.nullable(),
  limit: t.integer.nullable(),
  bonus: t.integer.nullable(),
  price: t.numeric.nullable(),
  score: scoreType.nullable(),
})

const field = declareTable("field", {
  id: t.uuid.primaryKey(),
  formId: t.uuid,
  position: t.integer,
  label: t.text,
})

const schema = defineSchema({ form, field }).$relations({
  form: { fields: many(field, { from: "id", to: "formId" }) },
  field: { form: one(form, { from: "formId", to: "id", required: true }) },
})

describe("the SQL of a function", () => {
  it("calls the function of its operands, with a plain value as a parameter", () => {
    const query = from(form).select(form => ({
      fallback: coalesce(form.limit, 0),
      largest: greatest(form.limit, form.bonus, 1),
      smallest: least(form.limit, form.bonus),
    }))

    expect(query.toSQL()).toEqual({
      text: 'SELECT coalesce("form"."limit", $1) AS "fallback", greatest("form"."limit", "form"."bonus", $2) AS "largest", least("form"."limit", "form"."bonus") AS "smallest" FROM "form" AS "form"',
      parameters: ["0", "1"],
    })
  })

  it("encodes a plain value with the type of the first operand", () => {
    const query = from(form).select(form => ({
      price: coalesce(form.price, 1.5),
      score: coalesce(form.score, { value: 7 }),
    }))

    expect(query.toSQL().parameters).toEqual(["1.5", "7"])
  })

  it("adds no cast to a plain value, which PostgreSQL types by the first operand", () => {
    const query = schema.form.select(form => ({
      value: coalesce(form.fields.count(), 0),
    }))

    expect(query.toSQL().text).toEndWith(', $1) AS "value" FROM "form" AS "form"')
  })

  it("takes a query as an operand, with its parameters in the order of the text", () => {
    const query = schema.form.select(form => ({
      value: coalesce(
        form.fields.where({ label: "label 1" }).max("position"),
        form.fields.where({ label: "label 2" }).max("position"),
        3,
      ),
    }))

    const { text, parameters } = query.toSQL()
    expect(text.match(/\(SELECT max/g)).toHaveLength(2)
    expect(parameters).toEqual(["label 1", "label 2", "3"])
  })

  it("parenthesizes the call as an operand of an operator", () => {
    const query = from(form)
      .where(form => coalesce(form.limit, 0).gt(3))
      .select("id")

    expect(query.toSQL().text).toEndWith('WHERE (coalesce("form"."limit", $1)) > $2')
  })
})

describe("the type of a function", () => {
  it("is the type of the first operand, which gives its operators", () => {
    const value = coalesce(sql(t.text)`'a'`, "b")

    expect(getType(value)).toBe(t.text)
    expect(toNode(value.like("a%")).kind).toBe("comparison")
  })

  it("is the type of the value of a query", () => {
    expect(getType(coalesce(from(field).max("position"), 0))).toBe(t.integer)
    expect(getType(coalesce(from(field).take().get("label"), ""))).toBe(t.text)
  })
})

describe("rejected operands", () => {
  it("rejects a first operand without a type", () => {
    const message = /The first operand of coalesce must be a query of one value/

    expect(() => coalesce(0 as never, 1 as never)).toThrow(message)
    expect(() => coalesce(null as never, 1 as never)).toThrow(message)
    expect(() => coalesce(sql`1` as never, 1 as never)).toThrow(message)
    expect(() => coalesce(t.integer as never, 1 as never)).toThrow(message)
    expect(() => coalesce(schema.$select({ a: from(form).count() }) as never, 1 as never)).toThrow(
      message,
    )
  })

  it("names the function in the error of a first operand", () => {
    expect(() => greatest(0 as never, 1 as never)).toThrow("The first operand of greatest")
    expect(() => least(0 as never, 1 as never)).toThrow("The first operand of least")
  })

  it("rejects a query of the first operand that an expression rejects", () => {
    const message = "An expression takes a query of one value"

    expect(() => coalesce(from(form).pluck("limit") as never, 1 as never)).toThrow(message)
    expect(() => coalesce(from(form).select("limit").take() as never, 1 as never)).toThrow(message)
  })

  it("rejects a plain null and undefined among the following operands", () => {
    const column = from(field).max("position")

    expect(() => coalesce(column, null as never)).toThrow("coalesce takes a value other than null")
    expect(() => greatest(column, undefined as never)).toThrow(
      "greatest takes a value other than undefined",
    )
    expect(() => least(column, null as never)).toThrow("least takes a value other than null")
  })

  it("rejects a following query that an expression rejects", () => {
    const column = from(field).max("position")

    expect(() => coalesce(column, from(field).pluck("position") as never)).toThrow(
      "An expression takes a query of one value",
    )
  })
})

describe("a query of a Db among the operands", () => {
  it("runs only in a statement of the same Db", () => {
    const database = createDatabase({ driver: createRecordingDriver().driver })
    const db = bindSchema(schema, database)
    const otherDb = bindSchema(schema, database)
    const query = db.form.select(() => ({
      value: coalesce(otherDb.field.max("position"), 0),
    }))

    expect(() => db.$compile(query)).toThrow("bound to another Db")
    expect(() =>
      db.$compile(
        db.form.select(() => ({
          value: coalesce(db.field.max("position"), 0),
        })),
      ),
    ).not.toThrow()
  })
})

describe("positionIn", () => {
  it("passes the list as one parameter, encoded with the type of the value", () => {
    const query = from(form).select(form => ({
      byName: positionIn(form.name, ["b", 'a"']),
      byScore: positionIn(form.score, [{ value: 7 }, null]),
    }))

    expect(query.toSQL()).toEqual({
      text: 'SELECT array_position(($1::text[]), "form"."name") AS "byName", array_position(($2::integer[]), "form"."score") AS "byScore" FROM "form" AS "form"',
      parameters: ['{"b","a\\""}', '{"7",NULL}'],
    })
  })

  it("converts the values of the list by the encoders of transformWithNull", () => {
    const type = t.text.nullable().transformWithNull({
      encode: (value: string) => (value === "absent" ? null : value),
      encodeNull: () => "none",
    })
    const query = from(form).select(() => ({
      position: positionIn(sql(type)`'a'`, [null, "absent"]),
    }))

    expect(query.toSQL().parameters).toEqual(['{"none",NULL}'])
  })

  it("is an integer", () => {
    expect(getType(positionIn(sql(t.text)`'a'`, ["a"]))).toBe(t.integer)
  })

  it("captures the list when the query is built", () => {
    const names = ["a"]
    const query = from(form).orderBy(form => positionIn(form.name, names))
    names.push("b")

    expect(query.select("id").toSQL().parameters).toEqual(['{"a"}'])
  })

  it("rejects a value without a type", () => {
    expect(getThrownError(() => positionIn(sql`1` as never, [] as never))).toEqual(
      new TypeError(
        "The first operand of positionIn must be a query of one value of a table or an expression with a type; build a sql fragment with a type, such as sql(t.integer)",
      ),
    )
  })

  it("rejects a value of a type that PostgreSQL does not find in an array", () => {
    expect(getThrownError(() => positionIn(sql(t.json)`'1'`, [1] as never))).toEqual(
      new TypeError(
        "positionIn takes a value of a type with SQL = other than an array, not of json",
      ),
    )
    expect(getThrownError(() => positionIn(sql(t.array(t.integer))`'{1}'`, [[1]]))).toEqual(
      new TypeError(
        "positionIn takes a value of a type with SQL = other than an array, not of integer[]",
      ),
    )
  })

  it("rejects a list other than an array of values", () => {
    const value = sql(t.integer)`1`

    expect(getThrownError(() => positionIn(value, from(field).pluck("position") as never))).toEqual(
      new TypeError("positionIn takes an array of values"),
    )
    expect(getThrownError(() => positionIn(value, [1, undefined as never]))).toEqual(
      new TypeError("positionIn takes a list of values other than undefined"),
    )
  })
})

describe("assumeNotNull", () => {
  it("returns the same expression", () => {
    const expression = sql(t.integer.nullable())`1`

    expect<unknown>(assumeNotNull(expression)).toBe(expression)
  })
})

describe("cast", () => {
  it("compiles a cast of an expression, in parentheses when it has an operator", () => {
    const query = from(form).select(form => ({
      column: cast(form.limit, t.bigint),
      property: cast(sql(t.jsonb)`j`.getText("limit"), t.integer).gt(3),
      nested: cast(cast(form.price, t.text), t.varchar),
    }))

    expect(query.toSQL()).toEqual({
      text: `SELECT "form"."limit"::bigint AS "column", ((j) ->> 'limit')::integer > $1 AS "property", "form"."price"::text::varchar AS "nested" FROM "form" AS "form"`,
      parameters: ["3"],
    })
  })

  it("takes a query of one value and a fragment without a type", () => {
    const query = schema.form.select(form => ({
      query: cast(form.fields.max("position"), t.text),
      fragment: cast(sql`${"5"}`, t.integer),
    }))

    const { text, parameters } = query.toSQL()
    expect(text).toContain(')::text AS "query"')
    expect(text).toContain('($1)::integer AS "fragment"')
    expect(parameters).toEqual(["5"])
  })

  it("casts a parameter to the type of its expression first", () => {
    const query = from(form).select(form => ({
      typed: cast(param(form.price, "1.5"), t.integer),
      raw: cast(param(sql`price`, "2"), t.integer),
    }))

    expect(query.toSQL()).toEqual({
      text: 'SELECT $1::numeric::integer AS "typed", $2::integer AS "raw" FROM "form" AS "form"',
      parameters: ["1.5", "2"],
    })
  })

  it("omits type parameters", () => {
    const query = from(form).select(form => ({
      name: cast(form.name, t.varchar.with(2)),
    }))

    expect(query.toSQL().text).toStartWith('SELECT "form"."name"::varchar AS "name"')
  })

  it("has its type, which gives its operators", () => {
    const value = cast(sql(t.integer)`1`, t.text)

    expect(getType(value)).toBe(t.text)
    expect(toNode(value.like("1%")).kind).toBe("comparison")
  })

  it("rejects a value other than a type, such as a column", () => {
    expect(getThrownError(() => cast(sql`1`, t.integer.primaryKey() as never))).toEqual(
      new TypeError("cast() accepts a type of kern-orm, not a column"),
    )
  })

  it("rejects a query of many rows", () => {
    expect(() => cast(from(field).pluck("position") as never, t.text)).toThrow(
      "An expression takes a query of one value",
    )
  })
})

describe("caseWhen", () => {
  it("compiles CASE of its branches in order, casting plain values to its type", () => {
    const query = from(form).select(form => ({
      value: caseWhen(
        t.integer,
        [
          [form.name.eq("x"), 1],
          [form.hint.isNull(), 2],
        ],
        0,
      ),
    }))

    expect(query.toSQL()).toEqual({
      text: 'SELECT CASE WHEN ("form"."name" = $1) THEN ($2::integer) WHEN ("form"."hint" IS NULL) THEN ($3::integer) ELSE ($4::integer) END AS "value" FROM "form" AS "form"',
      parameters: ["x", "1", "2", "0"],
    })
  })

  it("has no ELSE without a fallback", () => {
    const query = from(form).select(form => ({
      value: caseWhen(t.integer, [[form.name.eq("x"), 1]]),
    }))

    expect(query.toSQL().text).toContain("THEN ($2::integer) END")
  })

  it("takes a plain null as the value of a branch and as the fallback", () => {
    const query = from(form).select(form => ({
      value: caseWhen(t.integer, [[form.name.eq("x"), null]], null),
    }))

    expect(query.toSQL()).toMatchObject({ parameters: ["x", null, null] })
    expect(query.toSQL().text).toContain("THEN ($2::integer) ELSE ($3::integer) END")
  })

  it("casts neither an expression nor a query, which have their own SQL types", () => {
    const query = from(form).select(form => ({
      value: caseWhen(t.integer, [[form.name.eq("x"), form.limit]], from(field).max("position")),
    }))

    const { text } = query.toSQL()
    expect(text).toContain('THEN "form"."limit" ELSE (SELECT max(')
    expect(text).not.toContain("::integer")
  })

  it("encodes a plain value with its type and casts it without type parameters", () => {
    const query = from(form).select(form => ({
      score: caseWhen(scoreType, [[form.name.eq("x"), { value: 7 }]], { value: 0 }),
      price: caseWhen(t.numeric.with(10, 2), [[form.name.eq("y"), 1.5]]),
    }))

    const { text, parameters } = query.toSQL()
    expect(parameters).toEqual(["x", "7", "0", "y", "1.5"])
    expect(text).toContain("THEN ($5::numeric) END")
  })

  it("takes a query of one Boolean value as a condition", () => {
    const query = schema.form.select(form => ({
      value: caseWhen(t.integer, [[form.fields.exists(), 1]], 0),
    }))

    expect(query.toSQL().text).toContain('CASE WHEN EXISTS (SELECT FROM "field" AS "field"')
  })

  it("gives the fallback, or NULL of its type, without branches", () => {
    const query = from(form).select(() => ({
      fallback: caseWhen(t.integer, [], 5),
      missing: caseWhen(t.integer, []),
    }))

    expect(query.toSQL()).toEqual({
      text: 'SELECT $1::integer AS "fallback", $2::integer AS "missing" FROM "form" AS "form"',
      parameters: ["5", null],
    })
  })

  it("has its type, which gives its operators", () => {
    const value = caseWhen(t.text, [[sql`TRUE`, "a"]], "b")

    expect(getType(value)).toBe(t.text)
    expect(toNode(value.like("a%")).kind).toBe("comparison")
  })

  it("rejects a value other than a type, such as a column", () => {
    const message = "caseWhen() accepts a type of kern-orm, not a column"

    expect(() => caseWhen(t.integer.primaryKey() as never, [])).toThrow(message)
    expect(() => caseWhen(sql(t.integer)`1` as never, [])).toThrow(message)
  })

  it("rejects a type of kern-db, naming defineType", () => {
    expect(() => caseWhen(defineDbType({ sqlType: "ltree" }) as never, [])).toThrow(
      "caseWhen() accepts a type of kern-orm, not a type of kern-db, which has no operators; take a built-in type from kern-orm/types, or create a type from it with defineType() of kern-orm",
    )
  })

  it("rejects a condition other than an expression or a query", () => {
    const message = "A condition of caseWhen must be an expression or a query of one value"

    expect(() => caseWhen(t.integer, [[true as never, 1]])).toThrow(message)
    expect(() => caseWhen(t.integer, [[{ name: "x" } as never, 1]])).toThrow(message)
    expect(() => caseWhen(t.integer, [[null as never, 1]])).toThrow(message)
  })

  it("rejects the queries that an expression rejects", () => {
    const message = "An expression takes a query of one value"
    const positions = from(field).pluck("position") as never

    expect(() => caseWhen(t.integer, [[positions, 1]])).toThrow(message)
    expect(() => caseWhen(t.integer, [[sql`TRUE`, positions]])).toThrow(message)
    expect(() => caseWhen(t.integer, [], positions)).toThrow(message)
  })

  it("runs a query of a Db only in a statement of the same Db", () => {
    const database = createDatabase({ driver: createRecordingDriver().driver })
    const db = bindSchema(schema, database)
    const otherDb = bindSchema(schema, database)

    expect(() =>
      db.$compile(
        db.form.select(form => ({
          value: caseWhen(t.integer, [[otherDb.field.exists(), 1]], form.limit),
        })),
      ),
    ).toThrow("bound to another Db")
    expect(() =>
      db.$compile(
        db.form.select(form => ({
          value: caseWhen(t.integer, [[form.name.eq("x"), otherDb.field.max("position")]]),
        })),
      ),
    ).toThrow("bound to another Db")
  })
})

describePostgres("in PostgreSQL", ({ database, testTransaction, useTestFixture }) => {
  const form1Id = "00000000-0000-0000-0000-000000000001"
  const form2Id = "00000000-0000-0000-0000-000000000002"
  const form3Id = "00000000-0000-0000-0000-000000000003"

  useTestFixture(() =>
    database.script(`
      CREATE TABLE form (
        id uuid PRIMARY KEY,
        name text NOT NULL,
        hint text,
        "limit" integer,
        bonus integer,
        price numeric,
        score integer
      );
      CREATE TABLE field (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "formId" uuid NOT NULL,
        position integer NOT NULL,
        label text NOT NULL
      );
      INSERT INTO form (id, name, hint, "limit", bonus, price, score) VALUES
        ('${form1Id}', 'form 1', 'Hint', 5, 9, 1.50, 3),
        ('${form2Id}', 'form 2', NULL, NULL, 2, NULL, NULL),
        ('${form3Id}', 'form 3', NULL, NULL, NULL, NULL, NULL);
      INSERT INTO field ("formId", position, label) VALUES
        ('${form1Id}', 1, 'a'),
        ('${form1Id}', 12, 'b');
    `),
  )

  const db = bindSchema(schema, database)
  const byName = db.form.orderBy("name")

  it("replaces NULL with the first value other than NULL", async () => {
    const query = byName.select(form => ({
      hint: coalesce(form.hint, "none"),
      limit: coalesce(form.limit, form.bonus, 0),
    }))

    expect(await testTransaction(async () => await query)).toEqual([
      { hint: "Hint", limit: 5 },
      { hint: "none", limit: 2 },
      { hint: "none", limit: 0 },
    ])
  })

  it("skips NULL in greatest and least, which are NULL only when every operand is", async () => {
    const query = byName.select(form => ({
      largest: greatest(form.limit, form.bonus),
      smallest: least(form.limit, form.bonus),
    }))

    expect(await testTransaction(async () => await query)).toEqual([
      { largest: 9, smallest: 5 },
      { largest: 2, smallest: 2 },
      { largest: null, smallest: null },
    ])
  })

  it("decodes the result with the type of the first operand", async () => {
    const query = byName.select(form => ({
      score: coalesce(form.score, { value: 0 }),
      price: coalesce(form.price, 0),
    }))

    expect(await testTransaction(async () => await query)).toEqual([
      { score: { value: 3 }, price: "1.50" },
      { score: { value: 0 }, price: "0" },
      { score: { value: 0 }, price: "0" },
    ])
  })

  // A count is a `bigint` of PostgreSQL, which a check of the same SQL type would reject beside an `integer`.
  it("takes operands of different SQL types whose common type its type decodes", async () => {
    const query = byName.select(form => ({
      countFirst: greatest(form.fields.count(), form.bonus),
      countLater: greatest(form.bonus, form.fields.count()),
    }))

    expect(await testTransaction(async () => await query)).toEqual([
      { countFirst: 9, countLater: 9 },
      { countFirst: 2, countLater: 2 },
      { countFirst: 0, countLater: 0 },
    ])
  })

  it("rejects when the common type of its operands has another representation", async () => {
    const query = db.$select({
      value: greatest(
        sql(t.timestamp)`'2026-01-01 10:00'::timestamp`,
        sql(t.timestamptz)`'2026-01-01 10:00+00'::timestamptz`,
      ),
    })

    await expect(testTransaction(async () => await query)).rejects.toThrow(ResultDecodeError)
  })

  it("rejects operands without a common type", async () => {
    const query = db.$select({
      value: coalesce(sql(t.text)`'a'::text`, sql(t.text)`gen_random_uuid()`),
    })

    await expect(testTransaction(async () => await query)).rejects.toThrow("cannot be matched")
  })

  it("is the fallback for a query without its row, while the method of the query keeps the row missing", async () => {
    const missing = db.form.where({ name: "missing" }).take().get("hint")
    const query = db.$select({
      value: coalesce(missing, "fallback"),
    })

    expect(await testTransaction(async () => await query)).toEqual({ value: "fallback" })
    await expect(testTransaction(async () => await missing.coalesce("fallback"))).rejects.toThrow(
      NotFoundError,
    )
  })

  it("is an operand of an operator, a condition, a sort key, and an argument of an aggregate", async () => {
    const compared = db.form.where(form => coalesce(form.limit, 0).gte(5)).pluck("name")
    const condition = db.form.where(form => coalesce(form.limit.gt(3), false)).pluck("name")
    const sorted = db.form
      .orderBy(form => [desc(coalesce(form.bonus, 0)), desc(form.name)])
      .pluck("name")
    const aggregated = db.form.sum(form => coalesce(form.bonus, 100))

    expect(await testTransaction(async () => await compared)).toEqual(["form 1"])
    expect(await testTransaction(async () => await condition)).toEqual(["form 1"])
    expect(await testTransaction(async () => await sorted)).toEqual(["form 1", "form 2", "form 3"])
    expect(await testTransaction(async () => await aggregated)).toBe(111)
  })

  it("is a condition inside and", async () => {
    const query = db.form
      .where(form => and(coalesce(form.limit, 0).gte(5), coalesce(form.bonus, 0).gte(9)))
      .pluck("name")

    expect(await testTransaction(async () => await query)).toEqual(["form 1"])
  })

  it("is the value of a column of an update", async () => {
    const query = db.form
      .where({ name: "form 2" })
      .update(form => ({
        limit: coalesce(form.limit, form.bonus, 0),
      }))
      .pluck("limit")

    expect(await testTransaction(async () => await query)).toEqual([2])
  })

  it("nests in another function over queries of relations of each row", async () => {
    const query = byName.select(form => ({
      weight: greatest(coalesce(form.fields.max("position"), 0), coalesce(form.bonus, 0)),
    }))

    expect(await testTransaction(async () => await query)).toEqual([
      { weight: 12 },
      { weight: 2 },
      { weight: 0 },
    ])
  })

  describe("positionIn", () => {
    it("sorts records in the order of a list, with the others last", async () => {
      const query = db.form.orderBy(form => [positionIn(form.id, [form3Id, form1Id]), form.name])

      expect(await testTransaction(async () => await query.pluck("name"))).toEqual([
        "form 3",
        "form 1",
        "form 2",
      ])
    })

    it("sorts the records of a page after an offset in the order of a list", async () => {
      const ids = [form3Id, form1Id, form2Id]
      const query = db.form
        .where(form => form.id.in(ids))
        .orderBy(form => positionIn(form.id, ids))
        .offset(1)
        .select("name", form => ({
          fields: form.fields.orderBy(field => positionIn(field.label, ["b", "a"])).pluck("label"),
        }))

      expect(await testTransaction(async () => await query)).toEqual([
        { name: "form 1", fields: ["b", "a"] },
        { name: "form 2", fields: [] },
      ])
    })

    it("gives the first position of a value, also of NULL, or NULL out of the list", async () => {
      const query = byName.select(form => ({
        repeated: positionIn(form.name, ["form 2", "form 1", "form 1"]),
        ofNull: positionIn(form.bonus, [9, null]),
        inEmptyList: positionIn(form.id, []),
      }))

      expect(await testTransaction(async () => await query)).toEqual([
        { repeated: 2, ofNull: 1, inEmptyList: null },
        { repeated: 1, ofNull: null, inEmptyList: null },
        { repeated: null, ofNull: 2, inEmptyList: null },
      ])
    })

    it("takes a query of one value", async () => {
      const query = byName.select(form => ({
        position: positionIn(form.fields.max("position"), [1, 12]),
      }))

      expect(await testTransaction(async () => await query)).toEqual([
        { position: 2 },
        { position: null },
        { position: null },
      ])
    })

    it("finds values of types with representations of their own", async () => {
      const bytes = new Uint8Array([1, 2])
      const instant = "2026-01-01T10:00:00.000Z"
      const query = db.$select({
        bytea: positionIn(sql(t.bytea)`'\\x0102'::bytea`, [new Uint8Array(), bytes]),
        char: positionIn(sql(t.char)`'a'::char(1)`, ["b", "a"]),
        jsonb: positionIn(sql(t.jsonb)`'{"a": [1]}'::jsonb`, [{ a: [2] }, { a: [1] }]),
        // Its read expression applies only to results.
        timestamptzPortable: positionIn(
          sql(t.timestamptzPortable)`'2026-01-01 10:00+00'::timestamptz`,
          [instant],
        ),
      })

      expect(await testTransaction(async () => await query)).toEqual({
        bytea: 2,
        char: 2,
        jsonb: 2,
        timestamptzPortable: 1,
      })
    })
  })

  describe("cast", () => {
    it("compares and computes in the new type, which decodes the result", async () => {
      const query = db.form
        .where(form => cast(form.price, t.doublePrecision).gt(1))
        .select(form => ({
          price: cast(form.price, t.doublePrecision),
          score: cast(form.name.right(1), scoreType),
          total: cast(form.limit, t.bigint).add(cast(form.fields.count(), t.bigint)),
        }))

      expect(await testTransaction(async () => await query)).toEqual([
        { price: 1.5, score: { value: 1 }, total: 7n },
      ])
    })

    it("is NULL for NULL and a query without its row", async () => {
      const missing = db.form.where({ name: "missing" }).take()
      const query = db.$select({
        column: cast(sql(t.text.nullable())`NULL`, t.integer),
        query: cast(missing.get("name"), t.integer),
      })

      expect(await testTransaction(async () => await query)).toEqual({ column: null, query: null })
    })

    // PostgreSQL 17 rejects the cast.
    it.skipIf(serverVersion < 18)("is NULL for a JSON null value", async () => {
      const payload = t.jsonbWithJsonNull.of<{ limit: number } | JsonNull>()
      const converted = payload.transform({
        decode: value => (value === jsonNull ? 0 : value.limit),
      })
      const query = db.$select({
        json: cast(param(payload, jsonNull), t.integer),
        converted: cast(sql(converted)`'null'::jsonb`, t.integer),
        fallback: coalesce(cast(param(payload, jsonNull), t.integer), 7),
        mapped: cast(
          param(payload, jsonNull),
          t.integer.nullable().transformWithNull({ decodeNull: () => "none" }),
        ),
      })

      expect(await testTransaction(async () => await query)).toEqual({
        json: null,
        converted: null,
        fallback: 7,
        mapped: "none",
      })
    })

    it("rejects text that the type cannot read", async () => {
      const query = db.$select({
        value: cast(sql(t.text)`'1.5'::text`, t.integer),
      })

      await expect(testTransaction(async () => await query)).rejects.toThrow(
        'invalid input syntax for type integer: "1.5"',
      )
    })

    it("is a key of groups, a sort key, and the value of an update", async () => {
      const groups = db.form
        .select(form => ({
          suffix: cast(form.name.right(1), t.integer),
          count: count(),
        }))
        .groupBy((_form, selected) => selected.suffix)
        .orderBy((_form, selected) => desc(selected.suffix))
      const updated = db.form
        .where({ name: "form 3" })
        .update(form => ({
          limit: cast(form.name.right(1), t.integer),
        }))
        .pluck("limit")

      expect(await testTransaction(async () => await groups)).toEqual([
        { suffix: 3, count: 1 },
        { suffix: 2, count: 1 },
        { suffix: 1, count: 1 },
      ])
      expect(await testTransaction(async () => await updated)).toEqual([3])
    })
  })

  describe("caseWhen", () => {
    const weight = (name: string) =>
      db.form.where({ name }).get(form =>
        caseWhen(
          t.integer,
          [
            [form.name.eq("form 1"), 100],
            [form.name.eq("form 2"), 50],
          ],
          0,
        ),
      )

    it("gives the value of the first branch whose condition holds, or the fallback", async () => {
      expect(await testTransaction(async () => await weight("form 1"))).toBe(100)
      expect(await testTransaction(async () => await weight("form 2"))).toBe(50)
      expect(await testTransaction(async () => await weight("form 3"))).toBe(0)
    })

    it("is NULL when no condition holds without a fallback", async () => {
      const query = byName.select(form => ({
        value: caseWhen(t.integer, [[form.name.eq("form 2"), 5]]),
        empty: caseWhen(t.integer, []),
      }))

      expect(await testTransaction(async () => await query)).toEqual([
        { value: null, empty: null },
        { value: 5, empty: null },
        { value: null, empty: null },
      ])
    })

    // PostgreSQL resolves `CASE` of parameters alone as `text`, whose maximum of `100` and `50` is `50`.
    it("compares plain values by its type rather than as text", async () => {
      const query = db.form.max(form => caseWhen(t.integer, [[form.name.eq("form 1"), 100]], 50))

      expect(await testTransaction(async () => await query)).toBe(100)
    })

    it("decodes the result with its type", async () => {
      const query = byName.select(form => ({
        score: caseWhen(scoreType, [[form.name.eq("form 2"), { value: 7 }]], form.score),
        time: caseWhen(t.timestamptz, [[form.name.eq("form 1"), new Date(0)]]),
      }))

      expect(await testTransaction(async () => await query)).toEqual([
        { score: { value: 3 }, time: "1970-01-01T00:00:00.000000Z" },
        { score: { value: 7 }, time: null },
        { score: null, time: null },
      ])
    })

    it("takes correlated queries as conditions and values", async () => {
      const query = byName.select(form => ({
        value: caseWhen(t.integer, [[form.fields.exists(), form.fields.max("position")]], -1),
      }))

      expect(await testTransaction(async () => await query)).toEqual([
        { value: 12 },
        { value: -1 },
        { value: -1 },
      ])
    })

    it("is a condition, an operand of an operator, a sort key, and the value of an update", async () => {
      const condition = db.form
        .where(form => caseWhen(t.boolean, [[form.name.eq("form 1"), true]], false))
        .pluck("name")
      const compared = db.form
        .where(form => caseWhen(t.integer, [[form.name.eq("form 2"), 5]], 0).gt(1))
        .pluck("name")
      const sorted = db.form
        .orderBy(form => [desc(caseWhen(t.integer, [[form.name.eq("form 2"), 1]], 0)), form.name])
        .pluck("name")
      const updated = db.form
        .where({ name: "form 3" })
        .update(form => ({
          limit: caseWhen(t.integer, [[form.name.eq("form 3"), 8]], 0),
        }))
        .pluck("limit")

      expect(await testTransaction(async () => await condition)).toEqual(["form 1"])
      expect(await testTransaction(async () => await compared)).toEqual(["form 2"])
      expect(await testTransaction(async () => await sorted)).toEqual([
        "form 2",
        "form 1",
        "form 3",
      ])
      expect(await testTransaction(async () => await updated)).toEqual([8])
    })

    it("computes a weight from several sources through an aggregate and functions", async () => {
      const query = byName.select(form => ({
        weight: greatest(
          coalesce(
            form.fields.max(field =>
              caseWhen(
                t.integer,
                [
                  [field.label.eq("a"), 100],
                  [field.label.eq("b"), 50],
                ],
                0,
              ),
            ),
            0,
          ),
          coalesce(form.bonus, 0),
        ),
      }))

      expect(await testTransaction(async () => await query)).toEqual([
        { weight: 100 },
        { weight: 2 },
        { weight: 0 },
      ])
    })
  })

  // A function is a SQL fragment, so lowering keeps a page of a query whose nested queries hold one that refers to its table on the table.
  it("reads the columns of the parent row in nested queries of a page after an offset", async () => {
    const query = db.form
      .orderBy(form => desc(form.name))
      .limit(1)
      .offset(2)
      .select(form => ({
        name: form.name,
        positions: form.fields
          .orderBy("position")
          .pluck(field => least(field.position, form.limit)),
        value: coalesce(form.fields.max("position"), form.bonus),
      }))

    expect(await testTransaction(async () => await query)).toEqual([
      { name: "form 1", positions: [1, 5], value: 12 },
    ])
  })
})
