import { describe, expectTypeOf, test } from "bun:test"

import { sql } from "../expression/sql"
import type { Table } from "../table/table"
import { declareTable } from "../table/table"
import * as t from "../types"

import type { ManyRelationKeys } from "./relation"
import { many, one } from "./relation"
import { defineSchema, schemaRelations } from "./schema"

declare const flag: boolean

const user = declareTable("user", {
  id: t.uuid.primaryKey(),
  email: t.text.unique(),
  name: t.text,
})
const membership = declareTable(
  "membership",
  {
    userId: t.uuid,
    groupId: t.uuid,
    role: t.text,
  },
  { primaryKey: ["userId", "groupId"] },
)
const post = declareTable("post", {
  id: t.uuid.primaryKey(),
  authorId: t.uuid,
  editorId: t.uuid.nullable(),
  authorEmail: t.text,
})
const tables = defineSchema({ user, membership, post })

describe("DeclaredRelations", () => {
  test("gives a relation one as not required unless it sets required", () => {
    const relations = tables.$relations({
      post: {
        author: one(user, { from: "authorId", to: "id" }),
        editor: one(user, { from: "editorId", to: "id" }),
      },
    })[schemaRelations].post

    expectTypeOf(relations.author.required).toEqualTypeOf<false>()
    expectTypeOf(relations.editor.required).toEqualTypeOf<false>()
  })

  test("takes required of a relation one as declared", () => {
    const relations = tables.$relations({
      post: {
        author: one(user, { from: "authorId", to: "id", required: true }),
        authorByEmail: one(user, { from: "authorEmail", to: "email", required: false }),
        reviewer: one(user, { from: "authorId", to: "id", required: flag }),
      },
    })[schemaRelations].post

    expectTypeOf(relations.author.required).toEqualTypeOf<true>()
    expectTypeOf(relations.authorByEmail.required).toEqualTypeOf<false>()
    expectTypeOf(relations.reviewer.required).toEqualTypeOf<boolean>()
  })

  test("gives required as boolean where an optional required of a relation one may be missing", () => {
    const keys: { from: "authorId"; to: "id"; required?: true } = { from: "authorId", to: "id" }
    const relations = tables.$relations({
      post: {
        author: one(user, keys),
      },
    })[schemaRelations].post

    expectTypeOf(relations.author.required).toEqualTypeOf<boolean>()
  })

  test("gives required of a union of keys from every member of it", () => {
    const keys = { from: "authorId", to: "id" } as const
    const optionalKeys: typeof keys & { required?: true } = keys
    const relations = tables.$relations({
      post: {
        author: one(user, flag ? { ...keys, required: true } : { ...keys, required: false }),
        reviewer: one(user, flag ? { ...keys, required: true } : keys),
        editor: one(user, flag ? { ...keys, required: true } : optionalKeys),
        owner: one(user, flag ? keys : { from: "authorEmail", to: "email" }),
      },
    })[schemaRelations].post

    expectTypeOf(relations.author.required).toEqualTypeOf<boolean>()
    expectTypeOf(relations.reviewer.required).toEqualTypeOf<boolean>()
    expectTypeOf(relations.editor.required).toEqualTypeOf<boolean>()
    expectTypeOf(relations.owner.required).toEqualTypeOf<false>()
  })

  test("gives an undefined required as false", () => {
    const keys = { from: "authorId", to: "id" } as const
    const relations = tables.$relations({
      post: {
        author: one(user, { ...keys, required: undefined }),
        reviewer: one(user, { ...keys, required: flag ? true : undefined }),
        editor: one(user, flag ? { ...keys, required: true } : { ...keys, required: undefined }),
        owner: one(user, flag ? { ...keys, required: undefined } : { ...keys, required: true }),
      },
    })[schemaRelations].post

    expectTypeOf(relations.author.required).toEqualTypeOf<false>()
    expectTypeOf(relations.reviewer.required).toEqualTypeOf<boolean>()
    expectTypeOf(relations.editor.required).toEqualTypeOf<boolean>()
    expectTypeOf(relations.owner.required).toEqualTypeOf<boolean>()
  })

  test("gives required of keys of a generic function", () => {
    const keys = { from: "authorId", to: "id" } as const
    function requiredUser<K extends typeof keys>(keys: K) {
      return one(user, { ...keys, required: true })
    }
    function userOf<K extends typeof keys & { required: true }>(keys: K) {
      return one(user, keys)
    }
    function maybeRequiredUser<R extends boolean>(required: R) {
      return one(user, { ...keys, required })
    }
    const relations = tables.$relations({
      post: {
        author: requiredUser(keys),
        owner: userOf({ ...keys, required: true }),
        reviewer: maybeRequiredUser(false),
      },
    })[schemaRelations].post

    expectTypeOf(relations.author.required).toEqualTypeOf<true>()
    expectTypeOf(relations.owner.required).toEqualTypeOf<true>()
    expectTypeOf(relations.reviewer.required).toEqualTypeOf<false>()
  })

  test("checks required against an explicit type of the keys", () => {
    const keys = { from: "authorId", to: "id", required: true } as const
    const requiredOne = one<typeof post, typeof user, "authorId", "id", typeof keys>

    expectTypeOf(requiredOne(user, keys).required).toEqualTypeOf<true>()
    // @ts-expect-error The flag may be false.
    requiredOne(user, { ...keys, required: flag })
  })

  test("gives required of a union of declarations as the union of theirs", () => {
    const relations = tables.$relations({
      post: {
        author: flag
          ? one(user, { from: "authorId", to: "id", required: true })
          : one(user, { from: "authorId", to: "id" }),
      },
    })[schemaRelations].post

    expectTypeOf(relations.author.required).toEqualTypeOf<boolean>()
  })

  test("gives a relation many as not required", () => {
    const relations = tables.$relations({
      user: {
        posts: many(post, { from: "id", to: "authorId" }),
      },
    })[schemaRelations].user

    expectTypeOf(relations.posts.required).toEqualTypeOf<false>()
  })
})

describe("many", () => {
  const group = declareTable("group", {
    id: t.uuid.primaryKey(),
    ownerId: t.uuid,
    settings: t.json,
    draft: t.json.nullable(),
    visibility: t.enum("group_visibility", ["public", "private"]),
    archivedAt: t.timestamptz.nullable(),
  })
  const grouped = defineSchema({ user, membership, group })

  test("relates the records of two tables through a join table, by a single key of the source and a single or composite key of the target", () => {
    const relations = grouped.$relations({
      user: {
        groups: many(group, {
          from: "id",
          through: { table: membership, from: "userId", to: "groupId" },
          to: "id",
        }),
        ownedGroups: many(group, {
          from: "id",
          through: { table: membership, from: "userId", to: ["groupId", "userId"] },
          to: ["id", "ownerId"],
        }),
      },
    })[schemaRelations].user

    expectTypeOf(relations.groups.kind).toEqualTypeOf<"many">()
    expectTypeOf(relations.groups.target).toEqualTypeOf<typeof group>()
    expectTypeOf(relations.groups.targetKey).toEqualTypeOf<"group">()
    expectTypeOf(relations.ownedGroups.target).toEqualTypeOf<typeof group>()
  })

  test("rejects a key of either side of the join table that is not a column of its table with SQL =", () => {
    grouped.$relations({
      user: {
        wrongFrom: many(group, {
          // @ts-expect-error A user has no `ownerId`.
          from: "ownerId",
          through: {
            table: membership,
            from: "userId",
            to: "groupId",
          },
          to: "id",
        }),
        wrongThroughFrom: many(group, {
          from: "id",
          through: {
            table: membership,
            // @ts-expect-error A membership has no `id`.
            from: "id",
            to: "groupId",
          },
          to: "id",
        }),
        wrongThroughTo: many(group, {
          from: "id",
          through: {
            table: membership,
            from: "userId",
            // @ts-expect-error A membership has no `id`.
            to: "id",
          },
          to: "id",
        }),
        wrongTo: many(group, {
          from: "id",
          through: {
            table: membership,
            from: "userId",
            to: "groupId",
          },
          // @ts-expect-error A group has no `groupId`.
          to: "groupId",
        }),
        jsonTo: many(group, {
          from: "id",
          through: {
            table: membership,
            from: "userId",
            to: "groupId",
          },
          // @ts-expect-error JSON has no SQL =.
          to: "settings",
        }),
      },
    })
  })

  test("rejects keys of different numbers of columns on either side of the join table", () => {
    grouped.$relations({
      user: {
        wrongThroughFrom: many(group, {
          from: "id",
          through: {
            table: membership,
            // @ts-expect-error One column of a user and two of a membership.
            from: ["userId", "groupId"],
            to: "groupId",
          },
          to: "id",
        }),
        wrongTo: many(group, {
          from: "id",
          through: {
            table: membership,
            from: "userId",
            to: ["groupId", "userId"],
          },
          // @ts-expect-error Two columns of a membership and one of a group.
          to: "id",
        }),
      },
    })
  })

  test("rejects an unknown key, also in through", () => {
    const through = { table: membership, from: "userId", to: "groupId" } as const

    // @ts-expect-error Only one takes required.
    many(group, { from: "id", through, to: "id", required: true })
    // @ts-expect-error The option is named where.
    many(group, { from: "id", through: { ...through, were: {} }, to: "id" })
  })

  test("takes constants of columns of the target and of the join table in where", () => {
    const relations = grouped.$relations({
      user: {
        visibleGroups: many(group, {
          from: "id",
          through: { table: membership, from: "userId", to: "groupId", where: { role: "editor" } },
          to: "id",
          where: { archivedAt: null, visibility: "public" },
        }),
        ownedGroups: many(group, {
          from: "id",
          to: "ownerId",
          where: { archivedAt: "2026-01-01T00:00:00Z" },
        }),
      },
    })[schemaRelations].user

    expectTypeOf(relations.visibleGroups.target).toEqualTypeOf<typeof group>()
    expectTypeOf(relations.ownedGroups.through).toEqualTypeOf<undefined>()
  })

  test("rejects in where an unknown column, a value of another type, a query, an expression, null of a column that is not nullable, and a value of a column without SQL =", () => {
    const keys = { from: "id", to: "ownerId" } as const
    const through = { table: membership, from: "userId", to: "groupId" } as const

    // @ts-expect-error A group has no role.
    many(group, { ...keys, where: { role: "editor" } })
    // @ts-expect-error The visibility is not one of the enum.
    many(group, { ...keys, where: { visibility: "hidden" } })
    // @ts-expect-error A condition takes constants.
    many(group, { ...keys, where: { id: grouped.group.get("id") } })
    // @ts-expect-error A condition takes constants.
    many(group, { ...keys, where: { visibility: sql(t.text)`'public'` } })
    // @ts-expect-error The visibility is not nullable.
    many(group, { ...keys, where: { visibility: null } })
    // @ts-expect-error JSON has no SQL =.
    many(group, { ...keys, where: { settings: {} } })
    many(group, { ...keys, where: { draft: null } })
    // @ts-expect-error A membership has no visibility.
    many(group, { from: "id", through: { ...through, where: { visibility: "public" } }, to: "id" })
    // @ts-expect-error The role is text.
    many(group, { from: "id", through: { ...through, where: { role: 1 } }, to: "id" })
  })

  test("rejects keys typed with a join table that may lack it", () => {
    const through = { table: membership, from: "userId", to: "groupId" } as const
    // @ts-expect-error The keys lack through.
    const keys: ManyRelationKeys<typeof group, "id", typeof membership, "groupId"> = {
      from: "id",
      to: "id",
    }
    const optional: { from: "id"; through?: typeof through; to: "id" } = { from: "id", to: "id" }

    many(group, keys)
    // @ts-expect-error The keys may lack through.
    many(group, optional)
    // @ts-expect-error The keys may lack through.
    many(group, { from: "id", through: flag ? through : undefined, to: "id" })
    // @ts-expect-error The keys may lack through.
    many(group, { from: "id", ...(flag ? { through } : {}), to: "id" })
    many(group, { from: "id", through, to: "id" })
  })

  test("rejects a join table outside the schema", () => {
    defineSchema({ user, group }).$relations({
      user: {
        // @ts-expect-error The schema has no memberships.
        groups: many(group, {
          from: "id",
          through: { table: membership, from: "userId", to: "groupId" },
          to: "id",
        }),
      },
    })
  })
})

describe("one", () => {
  test("rejects columns to that include no key of the target", () => {
    // @ts-expect-error The name of a user is not a key.
    one(user, { from: "authorEmail", to: "name" })
    // @ts-expect-error A user is one column of the primary key of a membership.
    one(membership, { from: "authorId", to: "userId" })
  })

  test("rejects an unknown key, such as a misspelled one or through, also in keys declared before the call", () => {
    const through = { table: membership, from: "userId", to: "groupId" } as const
    const keys = { from: "authorId", through, to: "id" } as const
    const optionalKeys: { from: "authorId"; to: "id"; through?: object } = keys

    // @ts-expect-error The option is named required.
    one(user, { from: "authorId", to: "id", requird: true })
    // @ts-expect-error Only many takes through.
    one(user, { from: "authorId", through, to: "id" })
    // @ts-expect-error Only many takes through.
    one(user, keys)
    // @ts-expect-error The keys may have a key that a relation does not take.
    one(user, optionalKeys)
  })

  test("reports a wrong column at its own key", () => {
    one(user, {
      from: "authorId",
      // @ts-expect-error A user has no such column.
      to: "authorId",
    })
  })

  test("accepts columns to beyond a key, of a target whose type does not tell its keys, or of a union of tables of which one has the key", () => {
    const widened: Table<"user", typeof user.columns> = user
    const log = declareTable("log", {
      id: t.uuid,
    })

    one(user, { from: ["authorId", "authorEmail"], to: ["id", "name"] })
    one(widened, { from: "authorEmail", to: "name" })
    one(flag ? user : log, { from: "authorId", to: "id" })
  })

  describe("where", () => {
    const rule = declareTable(
      "rule",
      {
        id: t.uuid.primaryKey(),
        formId: t.uuid,
        kind: t.enum("rule_kind", ["opening", "closing"]),
        archivedAt: t.timestamptz.nullable(),
        settings: t.json,
        // Writes `null` as an empty string.
        slug: t.text.transformWithNull({ encodeNull: () => "" }),
        // Writes an empty string as `NULL`.
        note: t.text.nullable().transformWithNull({
          encode: (value: string) => (value === "" ? null : value),
        }),
      },
      {
        unique: [
          ["formId", "kind"],
          ["formId", "archivedAt"],
          ["formId", "slug"],
          ["formId", "note"],
        ],
      },
    )
    const kind = "closing" as "opening" | "closing"

    test("completes a key of the target with the columns that it compares with a value", () => {
      const relations = defineSchema({ post, rule }).$relations({
        post: {
          closingRule: one(rule, { from: "id", to: "formId", where: { kind: "closing" } }),
          activeRule: one(rule, { from: "id", to: "id", where: { archivedAt: null } }),
        },
      })[schemaRelations].post

      expectTypeOf(relations.closingRule.target).toEqualTypeOf<typeof rule>()
      expectTypeOf(relations.closingRule.required).toEqualTypeOf<false>()
      one(rule, { from: "id", to: "formId", where: { kind }, required: false })
      one(rule, { from: "id", to: "formId", where: { archivedAt: "2026-01-01T00:00:00Z" } })
      one(rule, { from: "id", to: "id", where: flag ? { kind } : {} })
    })

    test("completes a key with null that the type of its column writes as another value, and with a value that it may write as NULL", () => {
      one(rule, { from: "id", to: "formId", where: { slug: null } })
      one(rule, { from: "id", to: "formId", where: { note: "draft" } })
      // @ts-expect-error The type writes null as NULL.
      one(rule, { from: "id", to: "formId", where: { note: null } })
    })

    test("rejects columns that complete no key of the target, also with null or a value that may be missing", () => {
      const optionalWhere: { from: "id"; to: "formId"; where?: { kind: "closing" } } = {
        from: "id",
        to: "formId",
      }
      const optionalKind: { kind?: "closing" } = {}
      const archivedAt = null as string | null

      // @ts-expect-error A form has several rules.
      one(rule, { from: "id", to: "formId" })
      // @ts-expect-error A form has several rules.
      one(rule, { from: "id", to: "formId", where: {} })
      // @ts-expect-error A unique index allows several records with NULL.
      one(rule, { from: "id", to: "formId", where: { archivedAt: null } })
      // @ts-expect-error A unique index allows several records with NULL.
      one(rule, { from: "id", to: "formId", where: { archivedAt } })
      // @ts-expect-error The condition may be missing.
      one(rule, optionalWhere)
      // @ts-expect-error The value may be missing.
      one(rule, { from: "id", to: "formId", where: optionalKind })
      // @ts-expect-error One of the conditions completes no key.
      one(rule, { from: "id", to: "formId", where: flag ? { kind } : { archivedAt: null } })
    })

    test("rejects an unknown column, a value of another type, a query, and a value of a column without SQL =", () => {
      const keys = { from: "id", to: "id" } as const

      // @ts-expect-error A rule has no name.
      one(rule, { ...keys, where: { name: "closing" } })
      // @ts-expect-error A rule has no name.
      one(rule, { ...keys, where: { kind: "closing", name: "closing" } })
      // @ts-expect-error A rule has no name.
      one(rule, { ...keys, where: flag ? { kind: "closing" } : { name: "closing" } })
      // @ts-expect-error A rule has no name.
      one(rule, { ...keys, where: { name: undefined } })
      one(rule, { ...keys, where: flag ? { kind: "closing" } : { archivedAt: null } })
      // @ts-expect-error The kind is not one of the enum.
      one(rule, { ...keys, where: { kind: "middle" } })
      // @ts-expect-error A condition takes constants.
      one(rule, { ...keys, where: { formId: tables.post.get("id") } })
      // @ts-expect-error JSON has no SQL =.
      one(rule, { ...keys, where: { settings: {} } })
    })

    test("rejects a required relation, also in any member of a union of keys", () => {
      const keys = { from: "id", to: "id" } as const
      const where = { kind: "closing" } as const
      const chosen = flag ? { ...keys, required: false } : { ...keys, where, required: true }
      const required: { from: "id"; to: "id"; where: { kind: "closing" }; required?: true } = {
        from: "id",
        to: "id",
        where: { kind: "closing" },
      }

      // @ts-expect-error A foreign key does not guarantee the kind.
      one(rule, { from: "id", to: "id", where: { kind: "closing" }, required: true })
      // @ts-expect-error The relation may be required.
      one(rule, required)
      // @ts-expect-error The relation may be required.
      one(rule, flag ? { ...keys, where, required: true } : { ...keys, where, required: false })
      // @ts-expect-error The relation may be required.
      one(rule, flag ? { ...keys, where, required: false } : { ...keys, where, required: true })
      // @ts-expect-error The relation may be required.
      one(rule, flag ? { ...keys, where, required: true } : { ...keys, required: false })
      // @ts-expect-error The relation may be required.
      one(rule, flag ? { ...keys, required: false } : { ...keys, where, required: true })
      // @ts-expect-error The relation may be required.
      one(rule, chosen)
      // @ts-expect-error The relation may be required.
      one(rule, flag ? { ...keys, where, required: true } : keys)
      one(rule, { ...keys, where, required: undefined })
      one(rule, flag ? { ...keys, required: true } : { ...keys, where, required: false })
    })
  })
})
