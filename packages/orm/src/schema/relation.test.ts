import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"

import { equalityOperators } from "../expression/operators/equality"
import type { AnyRowSource } from "../table/table"
import { declareTable } from "../table/table"
import { defineType } from "../type/type"
import * as t from "../types"

import type { RelationMap } from "./relation"
import { addRelation, defineRelation, freezeRelations, many, one } from "./relation"

const form = declareTable("form", {
  id: t.uuid,
  ownerId: t.uuid,
  data: t.json,
})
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
      required: false,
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

  it("rejects a name of a column of its table or one starting with $", () => {
    const declaration = many(field, { from: "id", to: "formId" })
    const define = (name: string) =>
      defineRelation(form, "form", name, declaration, table => keys.get(table))

    expect(() => define("ownerId")).toThrow(
      'Relation "form.ownerId": a relation name must differ from the column keys of table "form"',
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
      'Relation "form.fields": columns "to" must include a key of table "form_field", primary or unique',
    )
  })

  it("keeps the keys of its declaration when the arrays change", () => {
    const from: string[] = ["id"]
    const declaration = many(field, { from, to: ["formId"] } as never)
    from[0] = "ownerId"

    expect(defineFields(declaration).from).toEqual(["id"])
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
          through: { table: link, from: "formId", to: "fieldId", where: { position: 1 } },
          to: "id",
        } as never),
      ),
    ).toEqual(new TypeError('through of many has no option "where"'))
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
