import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"
import { sql as databaseSql } from "kern-db"

import { equalityOperators } from "../expression/operators/equality"
import { param, sql } from "../expression/sql"
import { from } from "../query/select"
import type { AnyRowSource } from "../table/table"
import { declareTable } from "../table/table"
import { notNull } from "../table/unique-key"
import { defineType } from "../type/type"
import * as t from "../types"

import type { RelationMap } from "./relation"
import { addRelation, defineRelation, freezeRelations, many, one } from "./relation"

const form = declareTable(
  "form",
  {
    id: t.uuid,
    ownerId: t.uuid,
    data: t.json,
  },
  {
    computed: {
      summary: form => sql(t.text)`${form.data} ->> 'summary'`,
    },
  },
)
const field = declareTable(
  "form_field",
  {
    id: t.uuid,
    formId: t.uuid,
    ownerId: t.uuid,
    position: t.integer,
  },
  { unique: [["formId", "ownerId"]] },
)
/** Join table of forms and the fields they share. */
const link = declareTable("form_field_link", {
  formId: t.uuid,
  fieldId: t.uuid,
  ownerId: t.uuid,
  position: t.integer,
})
const other = declareTable("other", {
  id: t.uuid,
})

const keys = new Map<AnyRowSource, string>([
  [form, "form"],
  [field, "field"],
  [link, "link"],
])

function defineFields(declaration: unknown) {
  return defineRelation(form, "form", "fields", declaration, table => keys.get(table))
}

describe("defineRelation", () => {
  it("defines a relation by the keys of its declaration", () => {
    expect(defineFields(many(field, { from: "id", to: "formId" }))).toEqual({
      kind: "many",
      name: "fields",
      key: "form",
      source: form,
      target: field,
      targetKey: "field",
      from: ["id"],
      through: undefined,
      to: ["formId"],
      constants: [],
      throughConstants: [],
      required: false,
      scopedKey: undefined,
    })
  })

  it("defines a composite key", () => {
    const relation = defineFields(
      one(field, { from: ["id", "ownerId"], to: ["formId", "ownerId"] }),
    )

    expect(relation).toMatchObject({
      kind: "one",
      from: ["id", "ownerId"],
      to: ["formId", "ownerId"],
    })
  })

  it("defines a relation through a table by the keys of both of its sides, also composite ones", () => {
    const through = { table: link, from: "formId", to: ["fieldId", "ownerId"] } as const

    expect(defineFields(many(field, { from: "id", through, to: ["id", "ownerId"] }))).toMatchObject(
      {
        kind: "many",
        target: field,
        from: ["id"],
        through: { table: link, from: ["formId"], to: ["fieldId", "ownerId"] },
        to: ["id", "ownerId"],
        required: false,
      },
    )
  })

  it("rejects a value other than a declaration of many or one", () => {
    expect(() =>
      defineFields({ kind: "many", target: field, from: ["id"], to: ["formId"] }),
    ).toThrow('Relation "form.fields" must be declared with many or one')
  })

  it("rejects a name of a column or a computed column of its table or one starting with $", () => {
    const declaration = many(field, { from: "id", to: "formId" })
    const define = (name: string) =>
      defineRelation(form, "form", name, declaration, table => keys.get(table))

    expect(() => define("ownerId")).toThrow(
      'Relation "form.ownerId": a relation name must differ from the keys of the columns and the computed columns of table "form"',
    )
    expect(() => define("summary")).toThrow(
      'Relation "form.summary": a relation name must differ from the keys of the columns and the computed columns of table "form"',
    )
    expect(() => define("$fields")).toThrow(
      'Relation "form.$fields": a relation name must not start with "$"',
    )
    expect(() => define("toString")).not.toThrow()
  })

  it("rejects a target outside the schema", () => {
    expect(() => defineFields(many(other, { from: "id", to: "id" }))).toThrow(
      'Relation "form.fields" refers to table "other", which is not part of the schema',
    )
  })

  it("rejects a table outside the schema that the relation goes through", () => {
    expect(() =>
      defineFields(
        many(field, { from: "id", through: { table: other, from: "id", to: "id" }, to: "id" }),
      ),
    ).toThrow('Relation "form.fields" refers to table "other", which is not part of the schema')
  })

  it("rejects keys of different numbers of columns", () => {
    const error =
      'Relation "form.fields" must list as many columns in "to" as in "from", at least one'
    const declare = (from: unknown, to: unknown) => defineFields(many(field, { from, to } as never))

    expect(() => declare(["id", "ownerId"], ["formId"])).toThrow(error)
    expect(() => declare("id", ["formId", "ownerId"])).toThrow(error)
    expect(() => declare([], [])).toThrow(error)
  })

  it("rejects keys of different numbers of columns on a side of the table that the relation goes through", () => {
    const declare = (from: unknown, to: unknown) =>
      defineFields(
        many(field, { from: "id", through: { table: link, from, to }, to: "id" } as never),
      )

    expect(() => declare(["formId", "ownerId"], "fieldId")).toThrow(
      'Relation "form.fields" must list as many columns in "from" of "through" as in "from", at least one',
    )
    expect(() => declare("formId", ["fieldId", "ownerId"])).toThrow(
      'Relation "form.fields" must list as many columns in "to" as in "to" of "through", at least one',
    )
  })

  it("rejects a key that is not an own column of its table", () => {
    const declare = (from: string, to: string) => defineFields(many(field, { from, to } as never))

    expect(() => declare("formId", "formId")).toThrow(
      'Relation "form.fields": unknown column "formId" of table "form"',
    )
    expect(() => declare("id", "toString")).toThrow(
      'Relation "form.fields": unknown column "toString" of table "form_field"',
    )
    expect(() =>
      defineFields(
        many(field, {
          from: "id",
          through: { table: link, from: "id", to: "fieldId" },
          to: "id",
        } as never),
      ),
    ).toThrow('Relation "form.fields": unknown column "id" of table "form_field_link"')
  })

  it("rejects columns that SQL = does not compare as they are", () => {
    expect(() => defineFields(many(field, { from: "id", to: "position" } as never))).toThrow(
      'Relation "form.fields" cannot compare column "id" (uuid) of table "form" with column "position" (integer) of table "form_field" by SQL =',
    )
    expect(() => defineFields(many(field, { from: "data", to: "formId" } as never))).toThrow(
      'Relation "form.fields" cannot compare column "data" (json) of table "form" with column "formId" (uuid) of table "form_field" by SQL =',
    )
    expect(() =>
      defineFields(
        many(field, {
          from: "id",
          through: { table: link, from: "formId", to: "position" },
          to: "id",
        } as never),
      ),
    ).toThrow(
      'Relation "form.fields" cannot compare column "position" (integer) of table "form_field_link" with column "id" (uuid) of table "form_field" by SQL =',
    )
  })

  it("tells why it rejects an enum and another type of one name", () => {
    const draft = declareTable("draft", {
      status: t.enum("status", ["draft"]),
    })
    const label = declareTable("label", {
      status: defineType({ sqlType: "status" }).withOperators(equalityOperators),
    })

    const declaration = many(label, { from: "status", to: "status" })

    expect(() => defineRelation(draft, "draft", "labels", declaration, () => "label")).toThrow(
      "may be in different schemas, so give both columns one type",
    )
  })

  it("rejects a relation one whose columns to include no key of the target", () => {
    expect(() =>
      // @ts-expect-error The key of a field is its form and owner.
      defineFields(one(field, { from: "id", to: "formId" })),
    ).toThrow(
      'Relation "form.fields": columns "to", with those that "where" compares with a value other than NULL, must include a key of table "form_field", primary or unique',
    )
  })

  it("keeps the keys of its declaration when the arrays change", () => {
    const from: string[] = ["id"]
    const declaration = many(field, { from, to: ["formId"] } as never)
    from[0] = "ownerId"

    expect(defineFields(declaration).from).toEqual(["id"])
  })

  describe("where", () => {
    /** Text that writes an empty string as `NULL`. */
    const emptyAsNull = t.text.nullable().transformWithNull({
      decode: value => value ?? "",
      encode: (value: string) => (value === "" ? null : value),
    })
    /** Text that writes `null` as an empty string. */
    const nullAsEmpty = t.text.transformWithNull({ encodeNull: () => "" })
    /** Type with an `eq` of its own, which does not give it SQL `=`. */
    const looseText = defineType({ sqlType: "text" }).withOperators({
      eq: (self, value: string) => sql`lower(${self}) = lower(${param(self, value)})`,
    })
    const rule = declareTable(
      "rule",
      {
        id: t.uuid.primaryKey(),
        formId: t.uuid,
        kind: t.text,
        note: emptyAsNull,
        slug: nullAsEmpty,
        data: t.jsonb,
        archivedAt: t.timestamptz.nullable(),
        settings: t.json.nullable(),
        label: looseText.nullable(),
      },
      {
        unique: [
          ["formId", "kind"],
          ["formId", "note"],
          ["formId", "slug"],
          ["formId", "archivedAt"],
        ],
      },
    )
    const ruleKeys = new Map<AnyRowSource, string>([
      [form, "form"],
      [rule, "rule"],
      [link, "link"],
    ])

    function defineRules(declaration: unknown) {
      return defineRelation(form, "form", "rules", declaration, table => ruleKeys.get(table))
    }

    function declareRules(where: unknown) {
      return many(rule, { from: "id", to: "formId", where } as never)
    }

    it("gives the constants of columns of the target and of the table that the relation goes through", () => {
      const definition = defineRules(
        many(rule, {
          from: "id",
          through: { table: link, from: "formId", to: "fieldId", where: { position: 1 } },
          to: "id",
          where: { kind: "closing", archivedAt: null },
        }),
      )

      expect(definition.constants).toEqual([
        { key: "kind", value: { kind: "param", value: "closing", type: rule.columns.kind.type } },
        { key: "archivedAt", value: undefined },
      ])
      expect(definition.throughConstants).toMatchObject([{ key: "position", value: { value: 1 } }])
    })

    it("completes a key of the target of a relation one with a value other than NULL, by the value that its type writes", () => {
      const declare = (where: object) =>
        one(rule, { from: "id", to: "formId", where } as never) as unknown
      const error =
        'Relation "form.rules": columns "to", with those that "where" compares with a value other than NULL, must include a key of table "rule", primary or unique'

      expect(defineRules(declare({ kind: "closing" })).required).toBe(false)
      expect(defineRules(declare({ note: "draft" })).required).toBe(false)
      expect(defineRules(declare({ slug: null })).constants).toMatchObject([
        { value: { value: "" } },
      ])
      for (const where of [{}, { archivedAt: null }, { note: "" }]) {
        expect(() => defineRules(declare(where))).toThrow(error)
      }
    })

    it("keeps the constants of its declaration when the object changes", () => {
      const where = { kind: "closing" }
      const declaration = declareRules(where)
      where.kind = "opening"

      expect(defineRules(declaration).constants).toMatchObject([{ value: { value: "closing" } }])
    })

    it("rejects a column that its table does not have", () => {
      expect(() => defineRules(declareRules({ toString: "closing" }))).toThrow(
        'Relation "form.rules": unknown column "toString" of table "rule" in "where"',
      )
      expect(() =>
        defineRules(
          many(rule, {
            from: "id",
            through: { table: link, from: "formId", to: "fieldId", where: { kind: "closing" } },
            to: "id",
          } as never),
        ),
      ).toThrow(
        'Relation "form.rules": unknown column "kind" of table "form_field_link" in "where"',
      )
    })

    it("rejects undefined, an expression, a query, and an SQL fragment as a constant", () => {
      const reject = (value: unknown, given: string) =>
        expect(getThrownError(() => defineRules(declareRules({ kind: value })))).toEqual(
          new TypeError(
            `Relation "form.rules": "where" takes a constant or null for column "kind" of table "rule", not ${given}`,
          ),
        )

      reject(undefined, "undefined")
      reject(sql`'closing'`, "an expression or a query")
      reject(from(rule).get("kind"), "an expression or a query")
      reject(databaseSql`'closing'`, "an expression or a query")
      // The types take any value of a `jsonb` column.
      expect(() =>
        defineRules(many(rule, { from: "id", to: "formId", where: { data: sql`'{}'` } })),
      ).toThrow(
        '"where" takes a constant or null for column "data" of table "rule", not an expression or a query',
      )
    })

    it("rejects a value, but not null, of a column whose type has no SQL =", () => {
      expect(defineRules(declareRules({ settings: null, label: null })).constants).toEqual([
        { key: "settings", value: undefined },
        { key: "label", value: undefined },
      ])
      expect(() => defineRules(declareRules({ settings: {} }))).toThrow(
        'Relation "form.rules": "where" cannot compare column "settings" (json) of table "rule" with a value by SQL =',
      )
    })

    it("rejects a value other than an object of constants", () => {
      const error = new TypeError("where of a relation takes an object of constants of columns")

      for (const where of [null, "closing", [], sql`TRUE`, from(rule)]) {
        expect(getThrownError(() => declareRules(where))).toEqual(error)
      }
    })

    it("rejects a required relation one", () => {
      expect(() =>
        defineRules(
          one(rule, {
            from: "id",
            to: "formId",
            where: { kind: "closing" },
            required: true,
          } as never),
        ),
      ).toThrow(
        'Relation "form.rules" cannot be required: a foreign key does not guarantee the condition of its "where"',
      )
    })
  })

  describe("required", () => {
    const user = declareTable("user", {
      id: t.uuid.primaryKey(),
      groupId: t.uuid,
    })
    const post = declareTable("post", {
      id: t.uuid.primaryKey(),
      authorId: t.uuid,
      editorId: t.uuid.nullable(),
      groupId: t.uuid.nullable(),
    })
    const postKeys = new Map<AnyRowSource, string>([
      [user, "user"],
      [post, "post"],
    ])

    function defineTestRelation(declaration: unknown, source: AnyRowSource = post) {
      const key = postKeys.get(source)!
      return defineRelation(source, key, "related", declaration, table => postKeys.get(table))
    }

    it("is taken for a relation one as declared, and false where it is not set", () => {
      expect(
        defineTestRelation(one(user, { from: "authorId", to: "id", required: true })).required,
      ).toBe(true)
      expect(
        defineTestRelation(one(user, { from: "authorId", to: "id", required: false })).required,
      ).toBe(false)
      expect(defineTestRelation(one(user, { from: "authorId", to: "id" })).required).toBe(false)
      expect(defineTestRelation(one(user, { from: "editorId", to: "id" })).required).toBe(false)
    })

    it("is false for a relation one whose optional required is missing", () => {
      const keys: { from: "authorId"; to: "id"; required?: true } = { from: "authorId", to: "id" }

      expect(defineTestRelation(one(user, keys)).required).toBe(false)
    })

    it("rejects a required relation one with a nullable column from", () => {
      expect(() =>
        defineTestRelation(one(user, { from: "editorId", to: "id", required: true })),
      ).toThrow(
        'Relation "post.related" cannot be required: column "editorId" of table "post" is nullable',
      )
      expect(() =>
        defineTestRelation(
          one(user, { from: ["authorId", "groupId"], to: ["id", "groupId"], required: true }),
        ),
      ).toThrow(
        'Relation "post.related" cannot be required: column "groupId" of table "post" is nullable',
      )
    })

    it("rejects a required relation one by a key that holds only among the records that are not deleted", () => {
      const author = declareTable(
        "author",
        {
          email: t.uuid,
          code: t.uuid.nullable(),
          deletedAt: t.timestamptz.nullable(),
        },
        {
          softDelete: "deletedAt",
          unique: [
            { columns: ["email"], where: { deletedAt: null } },
            { columns: ["code"], where: { code: notNull } },
          ],
        },
      )
      const define = (to: "email" | "code", required: true | false) =>
        defineRelation(
          post,
          "post",
          "author",
          one(author, { from: "authorId", to, required } as never),
          () => "author",
        )

      expect(define("email", false).scopedKey).toEqual(["email"])
      expect(() => define("email", true)).toThrow(
        'Relation "post.author" cannot be required: key ("email") of table "author" is unique only among the records that are not deleted, and a foreign key cannot reference its partial index',
      )
      // The database may also have a full index, which a foreign key references.
      expect(define("code", true)).toMatchObject({ required: true, scopedKey: undefined })
    })

    it("is false for a relation many", () => {
      expect(defineTestRelation(many(post, { from: "id", to: "authorId" }), user).required).toBe(
        false,
      )
    })
  })
})

describe("many", () => {
  it("rejects an unknown key, also in through", () => {
    expect(
      getThrownError(() => many(field, { from: "id", to: "formId", required: true } as never)),
    ).toEqual(new TypeError('many has no option "required"'))
    expect(
      getThrownError(() =>
        many(field, {
          from: "id",
          through: { table: link, from: "formId", to: "fieldId", were: { position: 1 } },
          to: "id",
        } as never),
      ),
    ).toEqual(new TypeError('through of many has no option "were"'))
  })
})

describe("one", () => {
  it("rejects an unknown key, such as a misspelled one or through", () => {
    const keys = { from: ["id", "ownerId"], to: ["formId", "ownerId"] } as const
    const through = { table: link, from: ["formId", "ownerId"], to: ["fieldId", "ownerId"] }

    expect(getThrownError(() => one(field, { ...keys, requird: true } as never))).toEqual(
      new TypeError('one has no option "requird"'),
    )
    expect(getThrownError(() => one(field, { ...keys, through } as never))).toEqual(
      new TypeError('one has no option "through"'),
    )
  })
})

describe("addRelation", () => {
  const fields = defineFields(many(field, { from: "id", to: "formId" }))

  it("adds a definition once, however many times it is added", () => {
    const relations: RelationMap = new Map()
    addRelation(relations, "form", "fields", fields)
    addRelation(relations, "form", "fields", fields)

    expect(freezeRelations(relations)).toEqual({ form: { fields } })
  })

  it("rejects another definition of a relation of a table", () => {
    const relations: RelationMap = new Map()
    addRelation(relations, "form", "fields", fields)

    expect(() =>
      addRelation(
        relations,
        "form",
        "fields",
        defineFields(many(field, { from: "id", to: "formId" })),
      ),
    ).toThrow('Relation "form.fields" has two different definitions')
  })
})

describe("freezeRelations", () => {
  it("keeps keys that name properties of the object prototype as own properties", () => {
    const fields = defineFields(many(field, { from: "id", to: "formId" }))
    const relations: RelationMap = new Map([["__proto__", new Map([["toString", fields]])]])

    const frozen = freezeRelations(relations)

    expect(Object.keys(frozen)).toEqual(["__proto__"])
    expect(Object.keys(frozen["__proto__"]!)).toEqual(["toString"])
    expect(Object.isFrozen(frozen)).toBe(true)
    expect(Object.isFrozen(frozen["__proto__"])).toBe(true)
  })
})
