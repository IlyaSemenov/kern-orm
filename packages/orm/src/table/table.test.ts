import { describe, expect, it } from "bun:test"

import { getThrownError } from "@kern-orm/test-harness/errors"
import { defineType as defineDbType } from "kern-db"

import { sql } from "../expression/sql"
import { defineType } from "../type/type"
import * as t from "../types"

import type { Column } from "./column"
import { toSnakeCase } from "./snake-case"
import type { TableOptions } from "./table"
import {
  containsKey,
  createTableFactory,
  declareRows,
  declareTable,
  declareView,
  findColumn,
  findKey,
  findKeyTests,
  findScopedKeyDependency,
  isColumnOrComputedKey,
  isKey,
  isScopedKey,
} from "./table"
import type { UniqueKeyOptions } from "./unique-key"
import { notNull } from "./unique-key"

describe("declareTable", () => {
  it("rejects column keys reserved for column reference members", () => {
    expect(() =>
      declareTable("form", {
        $name: t.text,
      }),
    ).toThrow('Column key "$name" of table "form" must not start with "$"')
  })

  it("rejects the __proto__ column key", () => {
    expect(() =>
      declareTable("form", {
        ["__proto__"]: t.text,
      }),
    ).toThrow('Column key "__proto__" of table "form" is not allowed')
  })

  it("rejects the * column key, which selects all columns, and takes it as a name", () => {
    expect(() =>
      declareTable("form", {
        "*": t.text,
      }),
    ).toThrow('Column key "*" of table "form" is not allowed; use columnName("*")')
    expect(
      declareTable("form", {
        all: t.text.columnName("*"),
      }).columns.all.attributes.name,
    ).toBe("*")
  })

  it("rejects a nullable primary key column", () => {
    expect(() =>
      declareTable("form", {
        // @ts-expect-error A primary key column is not nullable.
        id: t.uuid.nullable().primaryKey(),
      }),
    ).toThrow('Primary key column "id" of table "form" must not be nullable')
  })

  it("rejects a column definition that is neither a type nor a column", () => {
    expect(() =>
      declareTable("form", {
        // @ts-expect-error A column definition is a type or a column.
        id: "uuid",
      }),
    ).toThrow('Column "id" of table "form" must be a type of kern-orm or a column')
  })

  it("rejects a type of kern-db as a column definition, naming defineType", () => {
    expect(() =>
      declareTable("form", {
        // @ts-expect-error A type of kern-db without operators is not a type of kern-orm.
        path: defineDbType({ sqlType: "ltree" }),
      }),
    ).toThrow(
      'Column "path" of table "form" must be a type of kern-orm or a column, not a type of kern-db, which has no operators; take a built-in type from kern-orm/types, or create a type from it with defineType() of kern-orm',
    )
  })

  it("derives a name for each use of a shared unnamed definition", () => {
    const userId = t.uuid.unique()
    const form = declareTable("form", {
      userId,
      title: t.text,
    })
    const submission = declareTable("form_submission", {
      authorId: userId,
    })

    expect(form.columns.userId.attributes).toEqual({
      name: "userId",
      nameDeclared: true,
      keyKind: "unique",
      hasDefault: false,
      default: undefined,
      defaultOnUpdate: undefined,
    })
    expect(form.columns.title.attributes.name).toBe("title")
    expect(submission.columns.authorId.attributes.name).toBe("authorId")
    expect(userId.attributes.name).toBeUndefined()
  })

  it("preserves the explicit name of a shared definition", () => {
    const createdAt = t.timestamptz.columnName("created_at")
    const form = declareTable("form", {
      createdAt,
    })
    const submission = declareTable("form_submission", {
      submittedAt: createdAt,
    })

    expect(form.columns.createdAt.attributes).toMatchObject({
      name: "created_at",
      nameDeclared: true,
    })
    expect(submission.columns.submittedAt.attributes.name).toBe("created_at")
    expect(createdAt.attributes).toMatchObject({ name: "created_at", nameDeclared: false })
  })

  it("names a reused column by its key unless columnName names it again", () => {
    const { declareTable: defineSnakeCaseTable } = createTableFactory({ columnName: toSnakeCase })
    const form = declareTable("form", {
      userId: t.uuid,
      title: t.text.columnName("form_title"),
    })
    const field = defineSnakeCaseTable("form_field", {
      formId: t.uuid.unique(),
    })
    const publishedField = declareView("published_field", {
      fieldLabel: t.text,
    })

    const copy = declareTable("form_copy", {
      userId: form.columns.userId,
      ownerId: form.columns.userId,
      authorId: form.columns.userId.unique(),
      editorId: form.columns.userId.columnName("userId"),
      formId: field.columns.formId,
      label: publishedField.columns.fieldLabel,
      name: form.columns.title,
      title: form.columns.title.columnName("form_title"),
    })

    expect(copy.columns.userId.attributes.name).toBe("userId")
    expect(copy.columns.ownerId.attributes.name).toBe("ownerId")
    expect(copy.columns.authorId.attributes).toMatchObject({ name: "authorId", keyKind: "unique" })
    expect(copy.columns.editorId.attributes.name).toBe("userId")
    expect(copy.columns.formId.attributes).toEqual({
      name: "formId",
      nameDeclared: true,
      keyKind: "unique",
      hasDefault: false,
      default: undefined,
      defaultOnUpdate: undefined,
    })
    expect(copy.columns.label.attributes.name).toBe("label")
    expect(copy.columns.name.attributes.name).toBe("name")
    expect(copy.columns.title.attributes.name).toBe("form_title")
    expect(form.columns.title.attributes.name).toBe("form_title")
    expect(field.columns.formId.attributes.name).toBe("form_id")
  })

  it("allows a name of columnName that another column has, as its key or by columnName", () => {
    const submission = declareTable("form_submission", {
      userId: t.uuid,
      owner: t.uuid.columnName("userId"),
      author: t.uuid.columnName("userId"),
    })

    expect(submission.columns.userId.attributes.name).toBe("userId")
    expect(submission.columns.owner.attributes.name).toBe("userId")
    expect(submission.columns.author.attributes.name).toBe("userId")
  })

  it("rejects a name longer than the 63 bytes that PostgreSQL keeps, counted in UTF-8", () => {
    const columns = {
      id: t.uuid,
    }

    expect(declareTable("x".repeat(63), columns).name).toBe("x".repeat(63))
    expect(declareTable("я".repeat(31), columns).name).toBe("я".repeat(31))
    expect(getThrownError(() => declareTable("x".repeat(64), columns))).toEqual(
      new Error(
        `Cannot use "${"x".repeat(64)}" as the name of a table: it is longer than 63 bytes in UTF-8, so PostgreSQL would truncate it to "${"x".repeat(63)}"; use a shorter name`,
      ),
    )
    expect(() => declareTable("я".repeat(32), columns)).toThrow(
      `PostgreSQL would truncate it to "${"я".repeat(31)}"`,
    )
  })

  it("rejects a column whose physical name is longer than PostgreSQL keeps, by its key or by columnName", () => {
    const longKey = "k".repeat(64)

    expect(() =>
      declareTable("form", {
        [longKey]: t.text,
      }),
    ).toThrow(
      `Cannot use "${longKey}" as the name of column "${longKey}" of table "form": it is longer than 63 bytes`,
    )
    expect(() =>
      declareTable("form", {
        title: t.text.columnName(longKey),
      }),
    ).toThrow(`Cannot use "${longKey}" as the name of column "title" of table "form"`)
    // The key itself never reaches PostgreSQL as an identifier of the table.
    expect(
      declareTable("form", {
        [longKey]: t.text.columnName("title"),
      }).columns[longKey]!.attributes.name,
    ).toBe("title")
  })

  it("freezes column attributes, so that tables sharing a column cannot change it", () => {
    const id = t.uuid.primaryKey()
    const form = declareTable("form", {
      id,
    })
    expect(Object.isFrozen(form.columns.id.attributes)).toBe(true)
  })

  it("rejects an unknown option, such as a misspelled one", () => {
    expect(
      getThrownError(() =>
        declareTable(
          "form",
          {
            deletedAt: t.timestamptz.nullable(),
          },
          { softDeleted: "deletedAt" } as never,
        ),
      ),
    ).toEqual(new TypeError('table "form" has no option "softDeleted"'))
  })

  describe("keys", () => {
    it("defines the keys marked on the columns, followed by the unique keys of the options", () => {
      const field = declareTable(
        "form_field",
        {
          id: t.uuid.primaryKey(),
          formId: t.uuid,
          position: t.integer,
          code: t.text.unique(),
        },
        { unique: [["formId", "position"]] },
      )

      expect(field.keys.primaryKey).toEqual(["id"])
      expect(field.keys.unique).toEqual([["code"], ["formId", "position"]])
    })

    it("takes a primary key of several columns from the options, in its order", () => {
      const membership = declareTable(
        "membership",
        {
          userId: t.uuid,
          groupId: t.uuid,
        },
        { primaryKey: ["groupId", "userId"] },
      )

      expect(membership.keys.primaryKey).toEqual(["groupId", "userId"])
      expect(membership.keys.unique).toEqual([])
    })

    it("takes a unique key of one or several columns with the predicate of its index", () => {
      const submission = declareTable(
        "submission",
        {
          formId: t.uuid,
          userId: t.uuid.nullable(),
          code: t.text.nullable(),
          date: t.date,
        },
        {
          unique: [
            ["formId", "date"],
            { columns: ["formId", "userId", "date"], where: { userId: notNull } },
            { columns: ["code"], where: { code: notNull } },
          ],
        },
      )

      expect(submission.keys.unique).toEqual([
        ["formId", "date"],
        ["formId", "userId", "date"],
        ["code"],
      ])
      expect(findKey(submission, ["userId", "date", "formId"])).toBe(submission.keys.unique[1])
      expect(findKeyTests(submission, ["date", "formId", "userId"])).toEqual({ userId: notNull })
      expect(findKeyTests(submission, ["code"])).toEqual({ code: notNull })
      expect(findKeyTests(submission, ["formId", "date"])).toBeUndefined()
    })

    it("takes a unique key of the records that are not deleted", () => {
      const submission = declareTable(
        "submission",
        {
          code: t.text,
          userId: t.uuid.nullable(),
          number: t.integer,
          deletedAt: t.timestamptz.nullable(),
        },
        {
          softDelete: "deletedAt",
          unique: [
            { columns: ["code"], where: { deletedAt: null } },
            { columns: ["userId", "number"], where: { deletedAt: null, userId: notNull } },
            { columns: ["code", "deletedAt"], where: { deletedAt: notNull } },
          ],
        },
      )

      expect(submission.keys.unique).toEqual([
        ["code"],
        ["userId", "number"],
        ["code", "deletedAt"],
      ])
      expect(findKeyTests(submission, ["number", "userId"])).toEqual({
        deletedAt: null,
        userId: notNull,
      })
      expect(isScopedKey(submission, ["code"])).toBe(true)
      expect(isScopedKey(submission, ["userId", "number"])).toBe(true)
      // This key tells the deleted records apart.
      expect(isScopedKey(submission, ["code", "deletedAt"])).toBe(false)
    })

    it("has no keys for a table that declares none, also with undefined options", () => {
      const log = declareTable("log", {
        message: t.text,
      })
      const audit = declareTable(
        "audit",
        {
          message: t.text,
        },
        undefined,
      )

      expect(log.keys.primaryKey).toBeUndefined()
      expect(log.keys.unique).toEqual([])
      expect(audit.keys.unique).toEqual([])
    })

    it("keeps the keys of its options frozen when the arrays change", () => {
      const primaryKey: ["userId", "groupId"] = ["userId", "groupId"]
      const membership = declareTable(
        "membership",
        {
          userId: t.uuid,
          groupId: t.uuid,
        },
        { primaryKey },
      )
      const listed: string[] = primaryKey
      listed[0] = "groupId"

      expect(membership.keys.primaryKey).toEqual(["userId", "groupId"])
      expect(Object.isFrozen(membership.keys)).toBe(true)
      expect(Object.isFrozen(membership.keys.primaryKey)).toBe(true)
      expect(Object.isFrozen(membership.keys.unique)).toBe(true)
    })

    it("rejects several columns marked with primaryKey()", () => {
      expect(() =>
        declareTable("membership", {
          userId: t.uuid.primaryKey(),
          groupId: t.uuid.primaryKey(),
        }),
      ).toThrow(
        'Table "membership" marks columns "userId" and "groupId" with primaryKey(); list the columns of a primary key of several columns in the options',
      )
    })

    it("rejects a primary key both on a column and in the options", () => {
      expect(() =>
        declareTable(
          "membership",
          {
            userId: t.uuid.primaryKey(),
            groupId: t.uuid,
          },
          // @ts-expect-error A column is marked with primaryKey().
          { primaryKey: ["userId", "groupId"] },
        ),
      ).toThrow(
        'Table "membership" declares its primary key both on column "userId" and in the options',
      )
    })

    it("rejects a list of fewer than two columns as a key of the options", () => {
      expect(() =>
        declareTable(
          "user",
          {
            email: t.text,
          },
          // @ts-expect-error A key of one column is marked on the column.
          { unique: [["email"]] },
        ),
      ).toThrow(
        'A key in the options of table "user" must be a list of at least two columns; mark a key of one column with primaryKey() or unique()',
      )
    })

    it("rejects a key of the options that lists an unknown column or a column twice", () => {
      expect(() =>
        declareTable(
          "membership",
          {
            userId: t.uuid,
          },
          // @ts-expect-error The table has no column "groupId".
          { primaryKey: ["userId", "groupId"] },
        ),
      ).toThrow('A key in the options of table "membership" lists unknown column "groupId"')
      expect(() =>
        declareTable(
          "membership",
          {
            userId: t.uuid,
          },
          // @ts-expect-error A key of the options lists inherited properties as no columns.
          { primaryKey: ["userId", "toString"] },
        ),
      ).toThrow('A key in the options of table "membership" lists unknown column "toString"')
      expect(() =>
        declareTable(
          "membership",
          {
            userId: t.uuid,
          },
          { primaryKey: ["userId", "userId"] },
        ),
      ).toThrow('A key in the options of table "membership" lists column "userId" twice')
    })

    it("rejects a nullable column of the primary key of the options", () => {
      expect(() =>
        declareTable(
          "membership",
          {
            userId: t.uuid,
            groupId: t.uuid.nullable(),
          },
          // @ts-expect-error A primary key column is not nullable.
          { primaryKey: ["userId", "groupId"] },
        ),
      ).toThrow('Primary key column "groupId" of table "membership" must not be nullable')
    })

    it("rejects two keys of the same columns, in any order", () => {
      expect(() =>
        declareTable(
          "membership",
          {
            userId: t.uuid,
            groupId: t.uuid,
          },
          { primaryKey: ["userId", "groupId"], unique: [["groupId", "userId"]] },
        ),
      ).toThrow('Table "membership" declares the key of columns "groupId", "userId" twice')
      expect(() =>
        declareTable(
          "user",
          {
            email: t.text.nullable().unique(),
          },
          { unique: [{ columns: ["email"], where: { email: notNull } }] },
        ),
      ).toThrow('Table "user" declares the key of columns "email" twice')
    })

    it("rejects invalid predicates of unique keys", () => {
      const define = (key: object) =>
        declareTable(
          "submission",
          {
            formId: t.uuid,
            userId: t.uuid.nullable(),
            status: t.text,
            size: defineType({ sqlType: "size", composite: true }).nullable(),
          },
          { unique: [key as UniqueKeyOptions<"formId">] },
        )
      const columns = ["formId", "userId"]
      const subject = 'where of unique key ("formId", "userId") of table "submission"'

      expect(() => define({ columns })).toThrow(
        `${subject} must be an object of columns, such as { formId: notNull }`,
      )
      expect(() => define({ columns, where: {} })).toThrow(
        `${subject} must test at least one column`,
      )
      expect(() => define({ columns, where: { status: notNull } })).toThrow(
        `${subject} tests "status", which is not a column of the key`,
      )
      expect(() => define({ columns, where: { userId: null } })).toThrow(
        `${subject} takes null only for the column of the softDelete option, not for "userId"`,
      )
      for (const value of [undefined, "user"]) {
        expect(() => define({ columns, where: { userId: value } })).toThrow(
          `${subject} takes only notNull for column "userId"`,
        )
      }
      expect(() => define({ columns: ["size"], where: { size: notNull } })).toThrow(
        'cannot test composite column "size", since IS NOT NULL leaves out a composite value with a NULL field',
      )
    })

    it("rejects a key of the records that are not deleted that has the column of softDelete, also under another key", () => {
      for (const column of ["deletedAt", "archivedAt"] as const) {
        expect(() =>
          declareTable(
            "user",
            {
              email: t.text,
              deletedAt: t.timestamptz.nullable().columnName("deleted_at"),
              archivedAt: t.timestamptz.nullable().columnName("deleted_at"),
            },
            {
              softDelete: "deletedAt",
              unique: [{ columns: ["email", column], where: { deletedAt: null } }],
            },
          ),
        ).toThrow(
          `where of unique key ("email", "${column}") of table "user" cannot test "deletedAt" to be NULL, since a unique index allows several records with NULL in a column of the key`,
        )
      }
    })

    it("rejects malformed declarations of unique keys", () => {
      const define = (key: unknown) =>
        declareTable(
          "user",
          {
            email: t.text.nullable(),
          },
          { unique: [key as UniqueKeyOptions<"email">] },
        )
      const where = { email: notNull }

      expect(() => define("email")).toThrow(
        'A unique key in the options of table "user" must be a list of columns or an object of columns and where',
      )
      expect(() => define({ columns: ["email"], where, name: "user_email_idx" })).toThrow(
        'A unique key of table "user" has no option "name"',
      )
      expect(() => define({ columns: [], where })).toThrow(
        'columns of a unique key in the options of table "user" must list at least one column',
      )
      expect(() => define({ columns: ["phone"], where })).toThrow(
        'A key in the options of table "user" lists unknown column "phone"',
      )
    })

    it("rejects unique keys of the options that are not an array", () => {
      const options = { unique: "email" } as unknown as TableOptions<"email">

      expect(() =>
        declareTable(
          "user",
          {
            email: t.text,
          },
          options,
        ),
      ).toThrow('Unique keys in the options of table "user" must be an array')
    })
  })

  describe("singleton", () => {
    it("tells whether the table holds at most one row, as its option declares", () => {
      const columns = {
        token: t.text,
      }

      expect(declareTable("license", columns, { singleton: true }).singleton).toBe(true)
      expect(declareTable("license", columns, { singleton: false }).singleton).toBe(false)
      expect(declareTable("license", columns, {}).singleton).toBe(false)
      expect(declareTable("license", columns).singleton).toBe(false)
    })

    it("rejects an option that is not a boolean", () => {
      const options = { singleton: "yes" } as unknown as TableOptions<"token">

      expect(() =>
        declareTable(
          "license",
          {
            token: t.text,
          },
          options,
        ),
      ).toThrow('The singleton option of table "license" must be a boolean')
    })
  })

  describe("schemaName", () => {
    const columns = {
      id: t.uuid.primaryKey(),
    }

    it("tells the PostgreSQL schema of the table, as its option declares", () => {
      expect(declareTable("invoice", columns, { schemaName: "billing" }).schemaName).toBe("billing")
      expect(declareTable("invoice", columns, {}).schemaName).toBeUndefined()
      expect(declareTable("invoice", columns).schemaName).toBeUndefined()
    })

    it("rejects an option that is not a non-empty string, such as a function, or is longer than PostgreSQL keeps", () => {
      const error = new TypeError(
        'The schemaName option of table "invoice" must be a non-empty string',
      )
      const options = { schemaName: () => "billing" } as unknown as TableOptions<"id", never>
      const longName = "b".repeat(64)

      expect(getThrownError(() => declareTable("invoice", columns, options))).toEqual(error)
      expect(getThrownError(() => declareTable("invoice", columns, { schemaName: "" }))).toEqual(
        error,
      )
      expect(
        getThrownError(() => declareTable("invoice", columns, { schemaName: longName })),
      ).toEqual(
        new Error(
          `Cannot use "${longName}" as the name of a PostgreSQL schema: it is longer than 63 bytes in UTF-8, so PostgreSQL would truncate it to "${"b".repeat(63)}"; use a shorter name`,
        ),
      )
    })
  })

  describe("computed", () => {
    const declare = (computed: unknown) =>
      declareTable(
        "event",
        {
          id: t.uuid,
          details: t.jsonb,
        },
        { computed } as never,
      )

    it("keeps the functions apart from the columns, frozen, without calling them", () => {
      const kind = () => {
        throw new Error("called")
      }
      const event = declare({ kind })

      expect(event.computed).toEqual({ kind })
      expect(Object.isFrozen(event.computed)).toBe(true)
      expect(Object.keys(event.columns)).toEqual(["id", "details"])
      expect(isColumnOrComputedKey(event, "kind")).toBe(true)
      expect(isColumnOrComputedKey(event, "id")).toBe(true)
      expect(isColumnOrComputedKey(event, "toString")).toBe(false)
    })

    it("is undefined without computed columns", () => {
      expect(declare(undefined).computed).toBeUndefined()
      expect(declare({}).computed).toBeUndefined()
      expect(
        declareTable("event", {
          id: t.uuid,
        }).computed,
      ).toBeUndefined()
    })

    it("rejects a key that a column has or that is reserved", () => {
      const compute = () => undefined

      expect(() => declare({ id: compute })).toThrow(
        'Computed column "id" of table "event" has the key of a column of the table',
      )
      expect(() => declare({ $kind: compute })).toThrow(
        'Computed column "$kind" of table "event" must not start with "$"',
      )
      expect(() => declare({ "*": compute })).toThrow(
        'Computed column "*" of table "event" is not allowed; use another key',
      )
      expect(() => declare({ ["__proto__"]: compute })).toThrow(
        'Computed column "__proto__" of table "event" is not allowed; use another key',
      )
    })

    it("rejects a value other than an object of functions", () => {
      expect(getThrownError(() => declare({ kind: sql(t.text)`'created'` }))).toEqual(
        new TypeError(
          'Computed column "kind" of table "event" must be a function that receives the columns and returns an expression',
        ),
      )
      expect(getThrownError(() => declare(() => ({})))).toEqual(
        new TypeError(
          'The computed option of table "event" must be an object of functions by the keys of the computed columns',
        ),
      )
    })
  })
})

describe("createTableFactory", () => {
  const {
    declareTable: defineSnakeCaseTable,
    declareView: defineSnakeCaseView,
    declareRows: defineSnakeCaseRows,
  } = createTableFactory({ columnName: toSnakeCase })

  it("names a type and a column by the function, keeping the other attributes", () => {
    const field = defineSnakeCaseTable("form_field", {
      id: t.uuid.primaryKey().hasDefault(),
      formId: t.uuid,
      createdAt: t.timestamptz.unique(),
    })

    expect(field.name).toBe("form_field")
    expect(field.columns.id.attributes).toEqual({
      name: "id",
      nameDeclared: true,
      keyKind: "primaryKey",
      hasDefault: true,
      default: undefined,
      defaultOnUpdate: undefined,
    })
    expect(field.columns.formId.attributes).toEqual({
      name: "form_id",
      nameDeclared: true,
      keyKind: undefined,
      hasDefault: false,
      default: undefined,
      defaultOnUpdate: undefined,
    })
    expect(field.columns.createdAt.attributes).toEqual({
      name: "created_at",
      nameDeclared: true,
      keyKind: "unique",
      hasDefault: false,
      default: undefined,
      defaultOnUpdate: undefined,
    })
  })

  it("uses the same convention for view columns and preserves explicit names", () => {
    const view = defineSnakeCaseView("published_field", {
      formId: t.uuid,
      fieldLabel: t.text.columnName("label"),
    })

    expect(view.kind).toBe("view")
    expect(view.columns.formId.attributes.name).toBe("form_id")
    expect(view.columns.fieldLabel.attributes.name).toBe("label")
  })

  it("names the columns of declared rows that have no name by the function", () => {
    const field = declareTable("form_field", {
      formId: t.uuid.columnName("FormID"),
      position: t.integer,
    })
    const rows = defineSnakeCaseRows({
      ...field.columns,
      fieldLabel: t.text,
      movedFrom: field.columns.position,
      sortKey: t.text.columnName("sortKey"),
    })

    expect(rows.columns.formId.attributes.name).toBe("FormID")
    expect(rows.columns.position.attributes.name).toBe("position")
    expect(rows.columns.fieldLabel.attributes.name).toBe("field_label")
    expect(rows.columns.movedFrom.attributes.name).toBe("position")
    expect(rows.columns.sortKey.attributes.name).toBe("sortKey")
  })

  it("rejects a name derived for a column of declared rows that another column keeps", () => {
    const field = defineSnakeCaseTable("form_field", {
      formId: t.uuid,
    })

    expect(
      getThrownError(() =>
        defineSnakeCaseRows({
          form_id: t.uuid,
          formId: field.columns.formId,
        }),
      ),
    ).toEqual(
      new Error(
        'Columns "form_id" and "formId" of declared rows have one physical name "form_id"; set another name with columnName()',
      ),
    )
  })

  it("names columns by any function", () => {
    // Orchid ORM 1.78.47 has only its own snakeCase, and declined a function of names: https://github.com/romeerez/orchid-orm/issues/197
    const { declareTable: defineCamelCaseTable } = createTableFactory({
      columnName: key => key.replace(/_(.)/g, (_, letter: string) => letter.toUpperCase()),
    })
    const person = defineCamelCaseTable("person", {
      person_category_id: t.uuid,
    })

    expect(person.columns.person_category_id.attributes.name).toBe("personCategoryId")
  })

  it("calls the function once for each column that columnName does not name in the declaration", () => {
    const keys: string[] = []
    const { declareTable: defineRecordingTable } = createTableFactory({
      columnName: key => {
        keys.push(key)
        return key
      },
    })

    const form = defineRecordingTable("form", {
      id: t.uuid,
      formId: t.uuid,
      lineTwo: t.text.columnName("line_2"),
    })
    defineRecordingTable("form_copy", {
      sourceId: form.columns.id,
      lineTwo: form.columns.lineTwo,
    })

    expect(keys).toEqual(["id", "formId", "sourceId", "lineTwo"])
  })

  it("keeps a name of columnName", () => {
    const field = defineSnakeCaseTable("form_field", {
      lineTwo: t.text.columnName("line_2"),
    })

    expect(field.columns.lineTwo.attributes.name).toBe("line_2")
  })

  it("leaves a column shared with other tables as it is", () => {
    const formId = t.uuid.unique()
    const field = defineSnakeCaseTable("form_field", {
      formId,
    })
    const plain = declareTable("plain", {
      formId,
    })

    expect(field.columns.formId.attributes.name).toBe("form_id")
    expect(plain.columns.formId.attributes.name).toBe("formId")
    expect(formId.attributes.name).toBeUndefined()
  })

  it("names a reused column by the function unless columnName names it again", () => {
    const form = declareTable("form", {
      userId: t.uuid,
      title: t.text.columnName("Title"),
    })
    const field = defineSnakeCaseTable("form_field", {
      formId: t.uuid,
    })
    const publishedField = declareView("published_field", {
      fieldLabel: t.text,
    })

    const copy = defineSnakeCaseTable("form_copy", {
      userId: form.columns.userId,
      ownerId: form.columns.userId,
      authorId: form.columns.userId.unique(),
      sourceFormId: field.columns.formId,
      parentFormId: field.columns.formId.columnName("form_id"),
      fieldLabel: publishedField.columns.fieldLabel,
      formTitle: form.columns.title,
      title: form.columns.title.columnName("Title"),
    })
    const view = defineSnakeCaseView("form_owner", {
      ownerId: form.columns.userId,
    })

    expect(copy.columns.userId.attributes.name).toBe("user_id")
    expect(copy.columns.ownerId.attributes.name).toBe("owner_id")
    expect(copy.columns.authorId.attributes).toMatchObject({ name: "author_id", keyKind: "unique" })
    expect(copy.columns.sourceFormId.attributes.name).toBe("source_form_id")
    expect(copy.columns.parentFormId.attributes.name).toBe("form_id")
    expect(copy.columns.fieldLabel.attributes.name).toBe("field_label")
    expect(copy.columns.formTitle.attributes.name).toBe("form_title")
    expect(copy.columns.title.attributes.name).toBe("Title")
    expect(view.columns.ownerId.attributes.name).toBe("owner_id")
    expect(form.columns.userId.attributes.name).toBe("userId")
  })

  it("keeps column keys in the keys of the options", () => {
    const answer = defineSnakeCaseTable(
      "form_answer",
      {
        submissionId: t.uuid,
        fieldId: t.uuid,
      },
      { primaryKey: ["submissionId", "fieldId"] },
    )

    expect(answer.keys.primaryKey).toEqual(["submissionId", "fieldId"])
  })

  it("keeps the PostgreSQL schema of the options of a table and of a view", () => {
    const columns = {
      userId: t.uuid,
    }
    const options = { schemaName: "billing" }

    expect(defineSnakeCaseTable("invoice", columns, options).schemaName).toBe("billing")
    expect(defineSnakeCaseView("debtor", columns, options).schemaName).toBe("billing")
  })

  it("keeps the computed columns of the options of a table", () => {
    const kind = () => undefined

    expect(
      createTableFactory({ columnName: toSnakeCase }).declareTable(
        "event",
        {
          id: t.uuid,
        },
        { computed: { kind } } as never,
      ).computed,
    ).toEqual({ kind })
  })

  it("keeps the checks of declareTable", () => {
    expect(() =>
      defineSnakeCaseTable("form", {
        $name: t.text,
      }),
    ).toThrow('Column key "$name" of table "form" must not start with "$"')
    expect(() =>
      defineSnakeCaseTable("form", {
        ["__proto__"]: t.text,
      }),
    ).toThrow('Column key "__proto__" of table "form" is not allowed')
    expect(() =>
      defineSnakeCaseTable("form", {
        // @ts-expect-error A column definition is a type or a column.
        id: "uuid",
      }),
    ).toThrow('Column "id" of table "form" must be a type of kern-orm or a column')
    expect(() =>
      defineSnakeCaseTable(
        "form",
        {
          id: t.uuid,
        },
        // @ts-expect-error A key lists the columns of the table.
        { unique: [["id", "form_id"]] },
      ),
    ).toThrow('A key in the options of table "form" lists unknown column "form_id"')
  })

  it("rejects two keys that derive one name", () => {
    expect(() =>
      defineSnakeCaseTable("form_field", {
        formId: t.uuid,
        form_id: t.uuid,
      }),
    ).toThrow(
      'Columns "formId" and "form_id" of table "form_field" have one physical name "form_id"',
    )
  })

  it("rejects a derived name that columnName gives another column, in either order", () => {
    expect(() =>
      defineSnakeCaseTable("form_submission", {
        userId: t.uuid,
        owner: t.uuid.columnName("user_id"),
      }),
    ).toThrow(
      'Columns "userId" and "owner" of table "form_submission" have one physical name "user_id"',
    )
    expect(() =>
      defineSnakeCaseTable("form_submission", {
        owner: t.uuid.columnName("user_id"),
        userId: t.uuid,
      }),
    ).toThrow(
      'Columns "userId" and "owner" of table "form_submission" have one physical name "user_id"',
    )
  })

  it("allows one name of columnName on two columns", () => {
    const submission = defineSnakeCaseTable("form_submission", {
      owner: t.uuid.columnName("user_id"),
      author: t.uuid.columnName("user_id"),
    })

    expect(submission.columns.owner.attributes.name).toBe("user_id")
    expect(submission.columns.author.attributes.name).toBe("user_id")
  })

  it("rejects collisions for reused columns unless both names are explicit", () => {
    const user = declareTable("user", {
      id: t.uuid,
    })
    const account = defineSnakeCaseTable("account", {
      id: t.uuid,
    })
    const collision = new Error(
      'Columns "id" and "owner" of table "form_submission" have one physical name "id"; set another name with columnName()',
    )

    for (const id of [user.columns.id, account.columns.id]) {
      expect(
        getThrownError(() =>
          defineSnakeCaseTable("form_submission", {
            id,
            owner: t.uuid.columnName("id"),
          }),
        ),
      ).toEqual(collision)
    }

    const submission = defineSnakeCaseTable("form_submission", {
      id: account.columns.id.columnName("id"),
      owner: t.uuid.columnName("id"),
    })

    expect(submission.columns.id.attributes.name).toBe("id")
    expect(submission.columns.owner.attributes.name).toBe("id")
  })

  it("rejects a derived name that is not a non-empty string", () => {
    const { declareTable: defineEmptyTable } = createTableFactory({
      columnName: () => "",
    })
    const { declareTable: defineUntypedTable } = createTableFactory({
      columnName: () => undefined as unknown as string,
    })

    expect(() =>
      defineEmptyTable("form", {
        id: t.uuid,
      }),
    ).toThrow('The name derived for column "id" of table "form" must be a non-empty string')
    expect(() =>
      defineUntypedTable("form", {
        id: t.uuid,
      }),
    ).toThrow('The name derived for column "id" of table "form" must be a non-empty string')
  })

  it("rejects a derived name that is longer than PostgreSQL keeps", () => {
    const { declareTable: definePrefixedTable } = createTableFactory({
      columnName: key => `${"p".repeat(61)}_${key}`,
    })

    expect(() =>
      definePrefixedTable("form", {
        id: t.uuid,
      }),
    ).toThrow(`Cannot use "${"p".repeat(61)}_id" as the name of column "id" of table "form"`)
  })

  it("rejects an option that is not a function", () => {
    // @ts-expect-error The option is a function.
    expect(() => createTableFactory({ columnName: "form_id" })).toThrow(
      "The columnName option of createTableFactory must be a function",
    )
    // @ts-expect-error The option is required.
    expect(() => createTableFactory({})).toThrow(
      "The columnName option of createTableFactory must be a function",
    )
  })
})

describe("declareView", () => {
  it("uses view keys for new and reused columns unless explicitly overridden", () => {
    const form = declareTable("form", {
      userId: t.uuid,
      title: t.text.columnName("form_title"),
    })
    const view = declareView("form_owner", {
      formTitle: t.text,
      ownerId: form.columns.userId,
      title: form.columns.title,
      heading: form.columns.title.columnName("form_title"),
    })

    expect(view.columns.formTitle.attributes.name).toBe("formTitle")
    expect(view.columns.ownerId.attributes.name).toBe("ownerId")
    expect(view.columns.title.attributes.name).toBe("title")
    expect(view.columns.heading.attributes.name).toBe("form_title")
  })

  it("tells the PostgreSQL schema of the view, as its option declares", () => {
    const columns = {
      userId: t.uuid,
    }

    expect(declareView("debtor", columns, { schemaName: "billing" }).schemaName).toBe("billing")
    expect(declareView("debtor", columns).schemaName).toBeUndefined()
  })

  it("rejects an unknown option, such as one of declareTable in a variable, which types accept", () => {
    const options = { schemaName: "billing", singleton: true }

    expect(
      getThrownError(() =>
        declareView(
          "debtor",
          {
            userId: t.uuid,
          },
          options,
        ),
      ),
    ).toEqual(new TypeError('view "debtor" has no option "singleton"'))
  })

  it("does not read an option of declareTable that its options inherit", () => {
    const options: { schemaName: string } = Object.create({
      unique: [["userId", "groupId"]],
      singleton: true,
      softDelete: "paidAt",
    })
    options.schemaName = "billing"

    expect(
      declareView(
        "debtor",
        {
          userId: t.uuid,
          groupId: t.uuid,
          paidAt: t.timestamptz.nullable(),
        },
        options,
      ),
    ).toMatchObject({
      schemaName: "billing",
      keys: { primaryKey: undefined, unique: [] },
      singleton: false,
      softDelete: undefined,
    })
  })

  it("rejects a name of the view or of a column that is longer than PostgreSQL keeps", () => {
    const longName = "v".repeat(64)

    expect(() =>
      declareView(longName, {
        id: t.uuid,
      }),
    ).toThrow(`Cannot use "${longName}" as the name of a view`)
    expect(() =>
      declareView("form_owner", {
        id: t.uuid.columnName(longName),
      }),
    ).toThrow(`Cannot use "${longName}" as the name of column "id" of view "form_owner"`)
  })

  it("rejects keys and defaults on view columns", () => {
    for (const id of [
      t.uuid.primaryKey(),
      t.uuid.unique(),
      t.uuid.hasDefault(),
      t.uuid.default("id"),
      t.uuid.defaultOnUpdate("id"),
    ]) {
      // @ts-expect-error View columns accept only a physical name.
      expect(() => declareView("published_form", { id })).toThrow(
        "cannot declare a key or a default",
      )
    }
  })
})

describe("declareRows", () => {
  it("names a column by its key unless the column has a name, of a declaration or of columnName", () => {
    const { declareTable: defineSnakeCaseTable } = createTableFactory({ columnName: toSnakeCase })
    const job = defineSnakeCaseTable("job", {
      id: t.integer,
      runAt: t.timestamptz,
    })
    const rows = declareRows({
      ...job.columns,
      failedClaimId: t.bigint,
      reason: t.text.columnName("failure_reason"),
    })

    expect(Object.keys(rows)).toEqual(["kind", "columns"])
    expect(rows.kind).toBe("rows")
    expect(Object.keys(rows.columns)).toEqual(["id", "runAt", "failedClaimId", "reason"])
    expect(rows.columns.id.attributes.name).toBe("id")
    expect(rows.columns.runAt.attributes.name).toBe("run_at")
    expect(rows.columns.failedClaimId.attributes.name).toBe("failedClaimId")
    expect(rows.columns.reason.attributes.name).toBe("failure_reason")
    expect(Object.isFrozen(rows)).toBe(true)
    expect(Object.isFrozen(rows.columns)).toBe(true)
  })

  it("drops the key and the defaults of a column, leaving the column that it takes unchanged", () => {
    const id = t.integer.primaryKey().hasDefault()
    const rows = declareRows({
      id,
      code: t.text.unique().default("none").defaultOnUpdate("changed"),
    })

    expect(rows.columns.id.type).toBe(t.integer)
    expect(rows.columns.id.attributes).toEqual({
      name: "id",
      nameDeclared: true,
      keyKind: undefined,
      hasDefault: false,
      default: undefined,
      defaultOnUpdate: undefined,
    })
    expect(rows.columns.code.attributes).toStrictEqual({
      name: "code",
      nameDeclared: true,
      keyKind: undefined,
      hasDefault: false,
      default: undefined,
      defaultOnUpdate: undefined,
    })
    expect(id.attributes.keyKind).toBe("primaryKey")
  })

  it("gives its columns names that other declared rows keep and a table replaces", () => {
    const claimed = declareRows({
      claimId: t.bigint.columnName("claim_id"),
      lockedBy: t.text,
    })
    const failed = declareRows({
      ...claimed.columns,
      failedClaimId: claimed.columns.claimId,
    })
    const claim = declareTable("claim", {
      claimId: claimed.columns.claimId,
    })

    expect(failed.columns.claimId.attributes.name).toBe("claim_id")
    expect(failed.columns.lockedBy.attributes.name).toBe("lockedBy")
    expect(failed.columns.failedClaimId.attributes.name).toBe("claim_id")
    expect(claim.columns.claimId.attributes.name).toBe("claimId")
  })

  it("takes * as a column key", () => {
    const rows = declareRows({
      "*": t.text,
    })

    expect(rows.columns["*"].attributes.name).toBe("*")
  })

  it("keeps the other checks of the column keys, names, and definitions of declareTable", () => {
    expect(
      getThrownError(() =>
        declareRows({
          $name: t.text,
        }),
      ),
    ).toEqual(new Error('Column key "$name" of declared rows must not start with "$"'))
    expect(
      getThrownError(() =>
        declareRows({
          ["__proto__"]: t.text,
        }),
      ),
    ).toEqual(
      new Error(
        'Column key "__proto__" of declared rows is not allowed; use columnName("__proto__")',
      ),
    )
    expect(
      getThrownError(() =>
        declareRows({
          // @ts-expect-error A column definition is a type or a column.
          id: "uuid",
        }),
      ),
    ).toEqual(new TypeError('Column "id" of declared rows must be a type of kern-orm or a column'))
    expect(() =>
      declareRows({
        id: t.uuid.columnName("i".repeat(64)),
      }),
    ).toThrow(`Cannot use "${"i".repeat(64)}" as the name of column "id" of declared rows`)
  })
})

describe("findColumn", () => {
  const form = declareTable("form", {
    name: t.text,
  })

  it("finds a column by its key", () => {
    expect(findColumn(form, "name")).toBe(form.columns.name)
  })

  it("finds no column under a missing key or a key of the object prototype", () => {
    expect(findColumn(form, "missing")).toBeUndefined()
    expect(findColumn(form, "toString")).toBeUndefined()
    expect(findColumn(form, "constructor")).toBeUndefined()
  })
})

describe("findScopedKeyDependency", () => {
  const declare = (scopedFirst: boolean, ...others: ["id", "email"][]) =>
    declareTable(
      "user",
      {
        id: t.uuid,
        email: t.text,
        deletedAt: t.timestamptz.nullable(),
      },
      {
        softDelete: "deletedAt",
        unique: scopedFirst
          ? [{ columns: ["email"], where: { deletedAt: null } }, ...others]
          : [...others, { columns: ["email"], where: { deletedAt: null } }],
      },
    )

  it("returns the only key among the columns that holds among the records that are not deleted", () => {
    expect(findScopedKeyDependency(declare(true), ["email", "id"])).toEqual(["email"])
  })

  it("returns none when another key among the columns holds for every record, in any order of declaration", () => {
    for (const scopedFirst of [true, false]) {
      const user = declare(scopedFirst, ["id", "email"])

      expect(findScopedKeyDependency(user, ["id", "email"])).toBeUndefined()
      expect(findScopedKeyDependency(user, ["email"])).toEqual(["email"])
    }
  })
})

describe("isKey, findKey, and containsKey", () => {
  const membership = declareTable(
    "membership",
    {
      userId: t.uuid,
      groupId: t.uuid.columnName("group_id"),
      code: t.text.unique(),
      role: t.text,
    },
    { primaryKey: ["userId", "groupId"] },
  )

  it("tell whether the columns are exactly a key, primary or unique, in any order", () => {
    expect(isKey(membership, ["groupId", "userId"])).toBe(true)
    expect(isKey(membership, ["code"])).toBe(true)
    expect(isKey(membership, ["userId"])).toBe(false)
    expect(isKey(membership, ["userId", "groupId", "role"])).toBe(false)
  })

  it("find the key of exactly the columns, in the order of the key", () => {
    expect(findKey(membership, ["groupId", "userId"])).toBe(membership.keys.primaryKey)
    expect(findKey(membership, ["code"])).toBe(membership.keys.unique[0])
    expect(findKey(membership, ["userId"])).toBeUndefined()
  })

  it("tell whether the columns include a key, primary or unique", () => {
    expect(containsKey(membership, ["role", "groupId", "userId"])).toBe(true)
    expect(containsKey(membership, ["role", "code"])).toBe(true)
    expect(containsKey(membership, ["userId", "role"])).toBe(false)
  })

  it("find no key of a table without keys", () => {
    const log = declareTable("log", {
      id: t.uuid,
    })

    expect(isKey(log, ["id"])).toBe(false)
    expect(containsKey(log, ["id"])).toBe(false)
  })

  it("read the keys of a table whose type does not tell them", () => {
    const id: Column<typeof t.uuid> = t.uuid.primaryKey()
    const widened = declareTable("widened", {
      id,
    })
    const pick = (keyed: boolean) =>
      declareTable("picked", {
        id: keyed ? t.uuid.primaryKey() : t.uuid,
      })

    expect(isKey(widened, ["id"])).toBe(true)
    expect(isKey(pick(true), ["id"])).toBe(true)
    expect(containsKey(pick(false), ["id"])).toBe(false)
  })
})
