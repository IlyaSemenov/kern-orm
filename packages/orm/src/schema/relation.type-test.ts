import { describe, expectTypeOf, test } from "bun:test"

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
    // @ts-expect-error A join table takes no conditions.
    many(group, { from: "id", through: { ...through, where: {} }, to: "id" })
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
    const optionalKeys: { from: "authorId"; to: "id"; where?: object } = keys

    // @ts-expect-error The option is named required.
    one(user, { from: "authorId", to: "id", requird: true })
    // @ts-expect-error A relation takes no conditions.
    one(user, { from: "authorId", to: "id", required: true, where: { name: "admin" } })
    // @ts-expect-error Only many takes through.
    one(user, { from: "authorId", through, to: "id" })
    // @ts-expect-error Only many takes through.
    one(user, keys)
    // @ts-expect-error The keys may have a key that a relation does not take.
    one(user, optionalKeys)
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
})
